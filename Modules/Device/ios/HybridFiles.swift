internal import Foundation
internal import NitroModules

final class HybridFiles: HybridFilesSpec {
  private static let queue = DispatchQueue(label: "app.daybook.files", qos: .userInitiated)

  static var documentsDirectory: String {
    FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].path
  }

  static var cacheDirectory: String {
    FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].path
  }

  static func writeText(path: String, contents: String) throws -> any Promise<Void> {
    return .parallel(queue) {
      let url = URL(fileURLWithPath: path)
      try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
      try contents.write(to: url, atomically: true, encoding: .utf8)
    }
  }

  static func writeBase64(path: String, base64: String) throws -> any Promise<Void> {
    return .parallel(queue) {
      guard let data = Data(base64Encoded: base64) else {
        throw RuntimeError("The data to write is not valid base64.")
      }
      let url = URL(fileURLWithPath: path)
      try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
      try data.write(to: url, options: .atomic)
    }
  }

  static func readText(path: String) throws -> any Promise<String> {
    return .parallel(queue) {
      try String(contentsOfFile: path, encoding: .utf8)
    }
  }

  static func readBase64(path: String) throws -> any Promise<String> {
    return .parallel(queue) {
      try Data(contentsOf: URL(fileURLWithPath: path)).base64EncodedString()
    }
  }

  static func exists(path: String) throws -> Bool {
    FileManager.default.fileExists(atPath: path)
  }

  static func remove(path: String) throws {
    guard FileManager.default.fileExists(atPath: path) else { return }
    try FileManager.default.removeItem(atPath: path)
  }

  static func fileSize(path: String) throws -> Double {
    guard let attributes = try? FileManager.default.attributesOfItem(atPath: path),
          let size = attributes[.size] as? NSNumber else { return 0 }
    return size.doubleValue
  }
}
