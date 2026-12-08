# The NitroUI module CMake globs only C++ sources. Compile the bundled SQLite C unit as well.
target_sources(Database PRIVATE "${CMAKE_CURRENT_LIST_DIR}/../cpp/DaybookSQLite.c")
