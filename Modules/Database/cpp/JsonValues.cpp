#include "JsonValues.hpp"

#include <cstdlib>
#include <cmath>
#include <cstdio>
#include <stdexcept>

namespace margelo::nitro::app::database {

namespace {

class Reader {
public:
  explicit Reader(std::string_view text) : _text(text) {}

  void skipSpace() {
    while (_pos < _text.size()) {
      char c = _text[_pos];
      if (c != ' ' && c != '\n' && c != '\r' && c != '\t') break;
      _pos++;
    }
  }

  bool consume(char expected) {
    skipSpace();
    if (_pos < _text.size() && _text[_pos] == expected) {
      _pos++;
      return true;
    }
    return false;
  }

  void expect(char expected) {
    if (!consume(expected)) fail(std::string("expected '") + expected + "'");
  }

  char peek() {
    skipSpace();
    if (_pos >= _text.size()) fail("unexpected end of input");
    return _text[_pos];
  }

  bool atEnd() {
    skipSpace();
    return _pos >= _text.size();
  }

  SqlValue readPrimitive() {
    char c = peek();
    if (c == '"') return readString();
    if (c == 'n') { literal("null"); return std::monostate{}; }
    if (c == 't') { literal("true"); return 1.0; }
    if (c == 'f') { literal("false"); return 0.0; }
    if (c == '-' || (c >= '0' && c <= '9')) return readNumber();
    fail("SQL parameters must be strings, numbers, booleans or null");
  }

  [[noreturn]] void fail(const std::string& reason) {
    throw std::invalid_argument("Invalid SQL parameter JSON at offset " + std::to_string(_pos) + ": " + reason);
  }

private:
  void literal(std::string_view word) {
    if (_text.substr(_pos, word.size()) != word) fail("invalid literal");
    _pos += word.size();
  }

  double readNumber() {
    size_t start = _pos;
    while (_pos < _text.size()) {
      char c = _text[_pos];
      if ((c >= '0' && c <= '9') || c == '-' || c == '+' || c == '.' || c == 'e' || c == 'E') {
        _pos++;
      } else {
        break;
      }
    }
    // std::from_chars for double needs iOS 26, so parse a bounded copy with strtod.
    std::string number(_text.substr(start, _pos - start));
    char* end = nullptr;
    double value = std::strtod(number.c_str(), &end);
    if (number.empty() || end != number.c_str() + number.size()) fail("invalid number");
    return value;
  }

  static void appendUtf8(std::string& out, uint32_t codePoint) {
    if (codePoint < 0x80) {
      out.push_back(static_cast<char>(codePoint));
    } else if (codePoint < 0x800) {
      out.push_back(static_cast<char>(0xC0 | (codePoint >> 6)));
      out.push_back(static_cast<char>(0x80 | (codePoint & 0x3F)));
    } else if (codePoint < 0x10000) {
      out.push_back(static_cast<char>(0xE0 | (codePoint >> 12)));
      out.push_back(static_cast<char>(0x80 | ((codePoint >> 6) & 0x3F)));
      out.push_back(static_cast<char>(0x80 | (codePoint & 0x3F)));
    } else {
      out.push_back(static_cast<char>(0xF0 | (codePoint >> 18)));
      out.push_back(static_cast<char>(0x80 | ((codePoint >> 12) & 0x3F)));
      out.push_back(static_cast<char>(0x80 | ((codePoint >> 6) & 0x3F)));
      out.push_back(static_cast<char>(0x80 | (codePoint & 0x3F)));
    }
  }

  uint32_t readHex4() {
    if (_pos + 4 > _text.size()) fail("truncated unicode escape");
    uint32_t value = 0;
    for (int i = 0; i < 4; i++) {
      char c = _text[_pos++];
      value <<= 4;
      if (c >= '0' && c <= '9') value |= static_cast<uint32_t>(c - '0');
      else if (c >= 'a' && c <= 'f') value |= static_cast<uint32_t>(c - 'a' + 10);
      else if (c >= 'A' && c <= 'F') value |= static_cast<uint32_t>(c - 'A' + 10);
      else fail("invalid unicode escape");
    }
    return value;
  }

  std::string readString() {
    _pos++; // opening quote
    std::string out;
    while (true) {
      if (_pos >= _text.size()) fail("unterminated string");
      char c = _text[_pos++];
      if (c == '"') break;
      if (c != '\\') {
        out.push_back(c);
        continue;
      }
      if (_pos >= _text.size()) fail("unterminated escape");
      char escape = _text[_pos++];
      switch (escape) {
        case '"': out.push_back('"'); break;
        case '\\': out.push_back('\\'); break;
        case '/': out.push_back('/'); break;
        case 'b': out.push_back('\b'); break;
        case 'f': out.push_back('\f'); break;
        case 'n': out.push_back('\n'); break;
        case 'r': out.push_back('\r'); break;
        case 't': out.push_back('\t'); break;
        case 'u': {
          uint32_t unit = readHex4();
          if (unit >= 0xD800 && unit <= 0xDBFF && _pos + 6 <= _text.size() && _text[_pos] == '\\' && _text[_pos + 1] == 'u') {
            _pos += 2;
            uint32_t low = readHex4();
            if (low >= 0xDC00 && low <= 0xDFFF) {
              unit = 0x10000 + ((unit - 0xD800) << 10) + (low - 0xDC00);
            } else {
              appendUtf8(out, 0xFFFD);
              unit = low;
            }
          }
          appendUtf8(out, unit);
          break;
        }
        default: fail("invalid escape");
      }
    }
    return out;
  }

  std::string_view _text;
  size_t _pos = 0;
};

std::vector<SqlValue> readArray(Reader& reader) {
  std::vector<SqlValue> values;
  reader.expect('[');
  if (reader.consume(']')) return values;
  do {
    values.push_back(reader.readPrimitive());
  } while (reader.consume(','));
  reader.expect(']');
  return values;
}

} // namespace

std::vector<SqlValue> parseParamArray(std::string_view json) {
  Reader reader(json);
  if (reader.atEnd()) return {};
  if (reader.peek() == 'n') return {}; // `null` means no parameters
  auto values = readArray(reader);
  if (!reader.atEnd()) reader.fail("trailing characters");
  return values;
}

std::vector<std::vector<SqlValue>> parseParamSets(std::string_view json) {
  Reader reader(json);
  std::vector<std::vector<SqlValue>> sets;
  reader.expect('[');
  if (reader.consume(']')) return sets;
  do {
    sets.push_back(readArray(reader));
  } while (reader.consume(','));
  reader.expect(']');
  if (!reader.atEnd()) reader.fail("trailing characters");
  return sets;
}

void appendJsonString(std::string& out, const unsigned char* value, int length) {
  static const char* hex = "0123456789abcdef";
  out.push_back('"');
  for (int i = 0; i < length; i++) {
    unsigned char c = value[i];
    switch (c) {
      case '"': out.append("\\\""); break;
      case '\\': out.append("\\\\"); break;
      case '\n': out.append("\\n"); break;
      case '\r': out.append("\\r"); break;
      case '\t': out.append("\\t"); break;
      default:
        if (c < 0x20) {
          out.append("\\u00");
          out.push_back(hex[c >> 4]);
          out.push_back(hex[c & 0xF]);
        } else {
          out.push_back(static_cast<char>(c));
        }
    }
  }
  out.push_back('"');
}

void appendJsonNumber(std::string& out, double value) {
  if (!std::isfinite(value)) {
    out.append("null");
    return;
  }
  double whole = 0;
  if (std::modf(value, &whole) == 0.0 && std::fabs(value) < 9.007199254740992e15) {
    out.append(std::to_string(static_cast<long long>(value)));
    return;
  }
  // std::to_chars for double needs iOS 16.3; %.17g round-trips every double.
  char buffer[40];
  int length = std::snprintf(buffer, sizeof(buffer), "%.17g", value);
  if (length <= 0) {
    out.append("null");
    return;
  }
  out.append(buffer, static_cast<size_t>(length));
}

} // namespace margelo::nitro::app::database
