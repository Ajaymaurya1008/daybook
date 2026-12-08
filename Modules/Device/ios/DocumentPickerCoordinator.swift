internal import Foundation
internal import UIKit

/// Delegate for one document picker presentation. Copies the chosen file into the cache directory,
/// because security-scoped URLs from other providers stop working once the picker is gone.
final class DocumentPickerCoordinator: NSObject, UIDocumentPickerDelegate {
  private let completion: (Result<String?, Error>) -> Void
  /// Keeps the coordinator alive while the picker is on screen; the picker holds its delegate weakly.
  private var retainSelf: DocumentPickerCoordinator?

  init(completion: @escaping (Result<String?, Error>) -> Void) {
    self.completion = completion
    super.init()
    retainSelf = self
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    defer { retainSelf = nil }
    guard let url = urls.first else {
      completion(.success(nil))
      return
    }
    do {
      let accessing = url.startAccessingSecurityScopedResource()
      defer { if accessing { url.stopAccessingSecurityScopedResource() } }
      let cache = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("imports", isDirectory: true)
      try FileManager.default.createDirectory(at: cache, withIntermediateDirectories: true)
      let destination = cache.appendingPathComponent(url.lastPathComponent)
      if FileManager.default.fileExists(atPath: destination.path) {
        try FileManager.default.removeItem(at: destination)
      }
      try FileManager.default.copyItem(at: url, to: destination)
      completion(.success(destination.path))
    } catch {
      completion(.failure(error))
    }
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    completion(.success(nil))
    retainSelf = nil
  }
}
