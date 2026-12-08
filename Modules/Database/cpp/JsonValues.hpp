#pragma once

#include <string>
#include <string_view>
#include <variant>
#include <vector>

namespace margelo::nitro::app::database {

/** One bindable SQLite parameter decoded from the JSON params document. */
using SqlValue = std::variant<std::monostate, double, std::string>;

/**
 * Decodes a JSON array of primitives (`[1, "a", null, true]`) into SQL values.
 * Booleans become 1 or 0. Nested arrays or objects throw, because SQLite cannot bind them.
 */
std::vector<SqlValue> parseParamArray(std::string_view json);

/** Decodes a JSON array of arrays into one parameter list per row, for batch inserts. */
std::vector<std::vector<SqlValue>> parseParamSets(std::string_view json);

/** Appends `value` to `out` as a quoted JSON string with all required escapes. */
void appendJsonString(std::string& out, const unsigned char* value, int length);

/** Appends a finite double as JSON. Non-finite values are written as null. */
void appendJsonNumber(std::string& out, double value);

} // namespace margelo::nitro::app::database
