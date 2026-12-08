internal import Foundation
internal import NitroModules
internal import UIKit
internal import UniformTypeIdentifiers

final class HybridShare: HybridShareSpec {
  static func shareFile(path: String, mimeType: String, title: String) throws -> any Promise<Bool> {
    guard FileManager.default.fileExists(atPath: path) else {
      throw RuntimeError("There is no file to share at \(path).")
    }
    let promise = Promise_bool.pending()
    DispatchQueue.main.async {
      guard let presenter = UIApplication.presenter else {
        promise.reject(error: RuntimeError("No screen is available to present the share sheet."))
        return
      }
      let controller = UIActivityViewController(activityItems: [URL(fileURLWithPath: path)], applicationActivities: nil)
      controller.title = title
      controller.completionWithItemsHandler = { _, completed, _, error in
        if let error {
          promise.reject(error: error)
        } else {
          promise.resolve(result: completed)
        }
      }
      // iPad presents the sheet as a popover, which needs an anchor.
      if let popover = controller.popoverPresentationController {
        popover.sourceView = presenter.view
        popover.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.maxY - 40, width: 0, height: 0)
        popover.permittedArrowDirections = []
      }
      presenter.present(controller, animated: true)
    }
    return promise
  }

  static func pickDocument(mimeTypes: [String]) throws -> any Promise<String?> {
    let types = mimeTypes.compactMap { UTType(mimeType: $0) }
    let promise = Promise_swift__Optional_swift__String_.pending()
    DispatchQueue.main.async {
      guard let presenter = UIApplication.presenter else {
        promise.reject(error: RuntimeError("No screen is available to present the document picker."))
        return
      }
      let picker = UIDocumentPickerViewController(forOpeningContentTypes: types.isEmpty ? [.data] : types, asCopy: true)
      let coordinator = DocumentPickerCoordinator { result in
        switch result {
        case .success(let path): promise.resolve(result: path)
        case .failure(let error): promise.reject(error: error)
        }
      }
      picker.delegate = coordinator
      picker.allowsMultipleSelection = false
      presenter.present(picker, animated: true)
    }
    return promise
  }
}
