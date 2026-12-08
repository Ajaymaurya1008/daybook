// Compiles the bundled SQLite amalgamation (public domain, https://sqlite.org) once for both
// platforms with the options Daybook relies on. The amalgamation keeps a non-source extension so
// neither SwiftPM nor the Android CMake glob compiles it a second time.
#define SQLITE_DQS 0
#define SQLITE_THREADSAFE 1
#define SQLITE_DEFAULT_MEMSTATUS 0
#define SQLITE_DEFAULT_WAL_SYNCHRONOUS 1
#define SQLITE_LIKE_DOESNT_MATCH_BLOBS 1
#define SQLITE_OMIT_DEPRECATED 1
#define SQLITE_OMIT_LOAD_EXTENSION 1
#define SQLITE_OMIT_SHARED_CACHE 1
#define SQLITE_USE_ALLOCA 1
#define SQLITE_ENABLE_FTS5 1
#define SQLITE_ENABLE_MATH_FUNCTIONS 1
#include "sqlite/sqlite3.amalgamation"
