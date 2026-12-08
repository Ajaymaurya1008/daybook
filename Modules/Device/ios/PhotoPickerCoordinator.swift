internal import Foundation
internal import PhotosUI
internal import UIKit

/// Delegate for one PHPicker presentation. PHPicker runs out of process, so no photo library
/// permission is needed: the app only receives the photo the user picks.
final class PhotoPickerCoordinator: NSObject, PHPickerViewControllerDelegate {
  private let completion: (Result<UIImage?, Error>) -> Void
  private var retainSelf: PhotoPickerCoordinator?

  init(completion: @escaping (Result<UIImage?, Error>) -> Void) {
    self.completion = completion
    super.init()
    retainSelf = self
  }

  func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
    picker.dismiss(animated: true)
    guard let provider = results.first?.itemProvider, provider.canLoadObject(ofClass: UIImage.self) else {
      completion(.success(nil))
      retainSelf = nil
      return
    }
    provider.loadObject(ofClass: UIImage.self) { [self] object, error in
      if let error {
        completion(.failure(error))
      } else {
        completion(.success(object as? UIImage))
      }
      retainSelf = nil
    }
  }
}
