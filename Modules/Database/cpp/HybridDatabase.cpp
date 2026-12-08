#include "HybridDatabase.hpp"

#include <cmath>
#include <stdexcept>

#include "sqlite/sqlite3.h"

namespace margelo::nitro::app::database {

namespace {

/** Finalizes a prepared statement when it leaves scope, including on exceptions. */
struct StatementGuard {
  sqlite3_stmt* statement = nullptr;
  ~StatementGuard() {
    if (statement != nullptr) sqlite3_finalize(statement);
  }
};

} // namespace

HybridDatabase::HybridDatabase(std::string path, sqlite3* connection)
    : HybridObject(), _path(std::move(path)), _connection(connection) {}

HybridDatabase::~HybridDatabase() {
  if (_connection != nullptr) sqlite3_close_v2(_connection);
}

std::shared_ptr<HybridDatabaseSpec> HybridDatabase::open(const std::string& path) {
  sqlite3* connection = nullptr;
  int flags = SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_FULLMUTEX;
  int status = sqlite3_open_v2(path.c_str(), &connection, flags, nullptr);
  if (status != SQLITE_OK) {
    std::string message = connection != nullptr ? sqlite3_errmsg(connection) : sqlite3_errstr(status);
    if (connection != nullptr) sqlite3_close_v2(connection);
    throw std::runtime_error("Could not open database at " + path + ": " + message);
  }
  sqlite3_busy_timeout(connection, 5000);
  char* error = nullptr;
  const char* pragmas = "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA synchronous=NORMAL; PRAGMA temp_store=MEMORY;";
  if (sqlite3_exec(connection, pragmas, nullptr, nullptr, &error) != SQLITE_OK) {
    std::string message = error != nullptr ? error : "unknown error";
    sqlite3_free(error);
    sqlite3_close_v2(connection);
    throw std::runtime_error("Could not configure database: " + message);
  }
  return std::make_shared<HybridDatabase>(path, connection);
}

std::string HybridDatabase::getSqliteVersion() {
  return sqlite3_libversion();
}

std::string HybridDatabase::getPath() {
  return _path;
}

bool HybridDatabase::getIsOpen() {
  std::lock_guard lock(_mutex);
  return _connection != nullptr;
}

sqlite3* HybridDatabase::requireConnection() {
  if (_connection == nullptr) throw std::runtime_error("The database at " + _path + " is closed.");
  return _connection;
}

void HybridDatabase::throwError(const std::string& context) {
  std::string message = _connection != nullptr ? sqlite3_errmsg(_connection) : "closed";
  throw std::runtime_error(context + ": " + message);
}

std::shared_ptr<HybridDatabase> HybridDatabase::self() {
  return std::dynamic_pointer_cast<HybridDatabase>(shared_from_this());
}

void HybridDatabase::bind(sqlite3_stmt* statement, const std::vector<SqlValue>& params) {
  int expected = sqlite3_bind_parameter_count(statement);
  if (static_cast<int>(params.size()) != expected) {
    throw std::invalid_argument("Statement expects " + std::to_string(expected) + " parameters but received " +
                                std::to_string(params.size()) + ".");
  }
  for (int index = 0; index < expected; index++) {
    const SqlValue& value = params[static_cast<size_t>(index)];
    int status = SQLITE_OK;
    if (std::holds_alternative<std::monostate>(value)) {
      status = sqlite3_bind_null(statement, index + 1);
    } else if (const double* number = std::get_if<double>(&value)) {
      double whole = 0;
      bool isInteger = std::modf(*number, &whole) == 0.0 && whole >= -9007199254740991.0 && whole <= 9007199254740991.0;
      status = isInteger ? sqlite3_bind_int64(statement, index + 1, static_cast<sqlite3_int64>(whole))
                         : sqlite3_bind_double(statement, index + 1, *number);
    } else {
      const std::string& text = std::get<std::string>(value);
      status = sqlite3_bind_text(statement, index + 1, text.data(), static_cast<int>(text.size()), SQLITE_TRANSIENT);
    }
    if (status != SQLITE_OK) throwError("Could not bind parameter " + std::to_string(index + 1));
  }
}

QueryResult HybridDatabase::runLocked(const std::string& sql, const std::vector<SqlValue>& params) {
  std::lock_guard lock(_mutex);
  sqlite3* connection = requireConnection();
  StatementGuard guard;
  if (sqlite3_prepare_v2(connection, sql.c_str(), static_cast<int>(sql.size()), &guard.statement, nullptr) != SQLITE_OK) {
    throwError("Could not prepare statement");
  }
  if (guard.statement == nullptr) {
    // Whitespace or a comment only.
    return QueryResult({}, AnyJSON{"[]"}, 0, static_cast<double>(sqlite3_last_insert_rowid(connection)));
  }
  bind(guard.statement, params);

  int columnCount = sqlite3_column_count(guard.statement);
  std::vector<std::string> columns;
  columns.reserve(static_cast<size_t>(columnCount));
  for (int column = 0; column < columnCount; column++) {
    const char* name = sqlite3_column_name(guard.statement, column);
    columns.emplace_back(name != nullptr ? name : "");
  }

  std::string rows = "[";
  bool firstRow = true;
  while (true) {
    int status = sqlite3_step(guard.statement);
    if (status == SQLITE_DONE) break;
    if (status != SQLITE_ROW) throwError("Could not run statement");
    if (!firstRow) rows.push_back(',');
    firstRow = false;
    rows.push_back('[');
    for (int column = 0; column < columnCount; column++) {
      if (column > 0) rows.push_back(',');
      switch (sqlite3_column_type(guard.statement, column)) {
        case SQLITE_INTEGER:
          appendJsonNumber(rows, static_cast<double>(sqlite3_column_int64(guard.statement, column)));
          break;
        case SQLITE_FLOAT:
          appendJsonNumber(rows, sqlite3_column_double(guard.statement, column));
          break;
        case SQLITE_TEXT:
          appendJsonString(rows, sqlite3_column_text(guard.statement, column), sqlite3_column_bytes(guard.statement, column));
          break;
        default:
          rows.append("null");
      }
    }
    rows.push_back(']');
  }
  rows.push_back(']');

  double changed = columnCount == 0 ? static_cast<double>(sqlite3_changes(connection)) : 0;
  double insertId = static_cast<double>(sqlite3_last_insert_rowid(connection));
  return QueryResult(std::move(columns), AnyJSON{std::move(rows)}, changed, insertId);
}

double HybridDatabase::runBatchLocked(const std::string& sql, const std::vector<std::vector<SqlValue>>& sets) {
  std::lock_guard lock(_mutex);
  sqlite3* connection = requireConnection();
  if (sqlite3_exec(connection, "BEGIN IMMEDIATE", nullptr, nullptr, nullptr) != SQLITE_OK) {
    throwError("Could not begin batch");
  }
  double total = 0;
  try {
    StatementGuard guard;
    if (sqlite3_prepare_v2(connection, sql.c_str(), static_cast<int>(sql.size()), &guard.statement, nullptr) != SQLITE_OK) {
      throwError("Could not prepare batch statement");
    }
    for (const auto& params : sets) {
      sqlite3_reset(guard.statement);
      sqlite3_clear_bindings(guard.statement);
      bind(guard.statement, params);
      int status = sqlite3_step(guard.statement);
      while (status == SQLITE_ROW) status = sqlite3_step(guard.statement);
      if (status != SQLITE_DONE) throwError("Could not run batch row " + std::to_string(static_cast<long long>(total)));
      total += static_cast<double>(sqlite3_changes(connection));
    }
  } catch (...) {
    sqlite3_exec(connection, "ROLLBACK", nullptr, nullptr, nullptr);
    throw;
  }
  if (sqlite3_exec(connection, "COMMIT", nullptr, nullptr, nullptr) != SQLITE_OK) {
    std::string message = sqlite3_errmsg(connection);
    sqlite3_exec(connection, "ROLLBACK", nullptr, nullptr, nullptr);
    throw std::runtime_error("Could not commit batch: " + message);
  }
  return total;
}

QueryResult HybridDatabase::execute(const std::string& sql, const AnyJSON& params) {
  return runLocked(sql, parseParamArray(params.stringRepresentation));
}

Promise<QueryResult> HybridDatabase::executeAsync(const std::string& sql, const AnyJSON& params) {
  auto values = parseParamArray(params.stringRepresentation);
  auto database = self();
  return Promise<QueryResult>::async([database, sql, values = std::move(values)]() {
    return database->runLocked(sql, values);
  });
}

Promise<double> HybridDatabase::executeBatchAsync(const std::string& sql, const AnyJSON& paramSets) {
  auto sets = parseParamSets(paramSets.stringRepresentation);
  auto database = self();
  return Promise<double>::async([database, sql, sets = std::move(sets)]() {
    return database->runBatchLocked(sql, sets);
  });
}

void HybridDatabase::executeScript(const std::string& sql) {
  std::lock_guard lock(_mutex);
  sqlite3* connection = requireConnection();
  char* error = nullptr;
  if (sqlite3_exec(connection, sql.c_str(), nullptr, nullptr, &error) != SQLITE_OK) {
    std::string message = error != nullptr ? error : "unknown error";
    sqlite3_free(error);
    throw std::runtime_error("Could not run script: " + message);
  }
}

void HybridDatabase::close() {
  std::lock_guard lock(_mutex);
  if (_connection == nullptr) return;
  sqlite3_close_v2(_connection);
  _connection = nullptr;
}

size_t HybridDatabase::getExternalMemorySize() noexcept {
  return 64 * 1024;
}

} // namespace margelo::nitro::app::database
