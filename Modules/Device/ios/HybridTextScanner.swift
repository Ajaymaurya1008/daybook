internal import Foundation
internal import NitroModules
internal import PhotosUI
internal import UIKit
internal import VisionKit

private typealias OptionalScanPromise = Promise___Device__SwiftContainer_swift__Optional___Device__ScanResult_

final class HybridTextScanner: HybridTextScannerSpec {
  static var isCameraScanAvailable: Bool {
    VNDocumentCameraViewController.isSupported
  }

  static func scanWithCamera(imagePath: String) throws -> any Promise<ScanResult?> {
    guard VNDocumentCameraViewController.isSupported else {
      throw RuntimeError("This device has no camera document scanner. Choose a photo or file instead.")
    }
    let promise = OptionalScanPromise.pending()
    DispatchQueue.main.async {
      guard let presenter = UIApplication.presenter else {
        promise.reject(error: RuntimeError("No screen is available to present the scanner."))
        return
      }
      let camera = VNDocumentCameraViewController()
      let coordinator = DocumentCameraCoordinator { result in
        complete(promise, result, imagePath: imagePath)
      }
      camera.delegate = coordinator
      presenter.present(camera, animated: true)
    }
    return promise
  }

  static func pickImage(imagePath: String) throws -> any Promise<ScanResult?> {
    let promise = OptionalScanPromise.pending()
    DispatchQueue.main.async {
      guard let presenter = UIApplication.presenter else {
        promise.reject(error: RuntimeError("No screen is available to present the photo picker."))
        return
      }
      var configuration = PHPickerConfiguration()
      configuration.filter = .images
      configuration.selectionLimit = 1
      let picker = PHPickerViewController(configuration: configuration)
      let coordinator = PhotoPickerCoordinator { result in
        complete(promise, result.map { image in image.map { [$0] } }, imagePath: imagePath)
      }
      picker.delegate = coordinator
      presenter.present(picker, animated: true)
    }
    return promise
  }

  static func recognizeFile(path: String, imagePath: String) throws -> any Promise<ScanResult> {
    return .parallel(TextRecognition.queue) {
      let url = URL(fileURLWithPath: path)
      let images: [UIImage]
      if url.pathExtension.lowercased() == "pdf" {
        images = try TextRecognition.renderPdf(at: url)
      } else if let image = UIImage(contentsOfFile: path) {
        images = [image]
      } else {
        throw RuntimeError("This file is not an image or PDF that can be read.")
      }
      return try TextRecognition.process(images, imagePath: imagePath)
    }
  }

  /// Runs OCR off the main thread and settles the promise exactly once.
  private static func complete(_ promise: OptionalScanPromise, _ result: Result<[UIImage]?, Error>, imagePath: String) {
    switch result {
    case .failure(let error):
      promise.reject(error: error)
    case .success(nil):
      promise.resolve(result: nil)
    case .success(let images?):
      TextRecognition.queue.async {
        do {
          promise.resolve(result: try TextRecognition.process(images, imagePath: imagePath))
        } catch {
          promise.reject(error: error)
        }
      }
    }
  }
}
