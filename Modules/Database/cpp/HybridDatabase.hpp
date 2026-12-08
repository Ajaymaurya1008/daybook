#pragma once

#include <Database/HybridDatabaseSpec.hpp>
#include <mutex>
#include <string>
#include <vector>

#include "JsonValues.hpp"

struct sqlite3;
struct sqlite3_stmt;

namespace margelo::nitro::app::database {

/** A serialised connection to one SQLite file. See `Database.nitro.ts` for the contract. */
class HybridDatabase final : public HybridDatabaseSpec {
public:
  HybridDatabase(std::string path, sqlite3* connection);
  ~HybridDatabase() override;

  static std::shared_ptr<HybridDatabaseSpec> open(const std::string& path);
  static std::string getSqliteVersion();

  std::string getPath() override;
  bool getIsOpen() override;
  QueryResult execute(const std::string& sql, const AnyJSON& params) override;
  Promise<QueryResult> executeAsync(const std::string& sql, const AnyJSON& params) override;
  Promise<double> executeBatchAsync(const std::string& sql, const AnyJSON& paramSets) override;
  void executeScript(const std::string& sql) override;
  void close() override;
  size_t getExternalMemorySize() noexcept override;

private:
  QueryResult runLocked(const std::string& sql, const std::vector<SqlValue>& params);
  double runBatchLocked(const std::string& sql, const std::vector<std::vector<SqlValue>>& sets);
  void bind(sqlite3_stmt* statement, const std::vector<SqlValue>& params);
  sqlite3* requireConnection();
  [[noreturn]] void throwError(const std::string& context);
  std::shared_ptr<HybridDatabase> self();

  std::string _path;
  sqlite3* _connection;
  std::mutex _mutex;
};

} // namespace margelo::nitro::app::database
