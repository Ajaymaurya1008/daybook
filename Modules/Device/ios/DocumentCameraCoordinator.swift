internal import Foundation
internal import UIKit
internal import VisionKit

/// Delegate for one VisionKit document camera session. Collects the corrected page images.
final class DocumentCameraCoordinator: NSObject, VNDocumentCameraViewControllerDelegate {
  private let completion: (Result<[UIImage]?, Error>) -> Void
  private var retainSelf: DocumentCameraCoordinator?

  init(completion: @escaping (Result<[UIImage]?, Error>) -> Void) {
    self.completion = completion
    super.init()
    retainSelf = self
  }

  func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFinishWith scan: VNDocumentCameraScan) {
    let pages = (0..<min(scan.pageCount, 5)).map { scan.imageOfPage(at: $0) }
    controller.dismiss(animated: true)
    completion(.success(pages))
    retainSelf = nil
  }

  func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {
    controller.dismiss(animated: true)
    completion(.success(nil))
    retainSelf = nil
  }

  func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFailWithError error: Error) {
    controller.dismiss(animated: true)
    completion(.failure(error))
    retainSelf = nil
  }
}
