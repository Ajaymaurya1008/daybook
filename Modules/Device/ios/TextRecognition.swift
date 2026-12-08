internal import Foundation
internal import NitroModules
internal import PDFKit
internal import UIKit
internal import Vision

/// On-device OCR with Vision, plus the image handling around it.
enum TextRecognition {
  static let queue = DispatchQueue(label: "app.daybook.text-recognition", qos: .userInitiated)

  /// Recognises each page and returns all lines in reading order, page by page.
  static func recognize(_ pages: [CGImage]) throws -> [String] {
    var lines: [String] = []
    for page in pages {
      let request = VNRecognizeTextRequest()
      request.recognitionLevel = .accurate
      request.usesLanguageCorrection = true
      request.automaticallyDetectsLanguage = true
      try VNImageRequestHandler(cgImage: page, options: [:]).perform([request])
      let observations = (request.results ?? []).sorted { lhs, rhs in
        // Vision's origin is bottom-left; sort rows top to bottom, then left to right.
        abs(lhs.boundingBox.midY - rhs.boundingBox.midY) > 0.01 ? lhs.boundingBox.midY > rhs.boundingBox.midY : lhs.boundingBox.minX < rhs.boundingBox.minX
      }
      lines.append(contentsOf: mergeRows(observations))
    }
    return lines
  }

  /// Joins observations that sit on the same printed row, so "Total" and "₹1,240.00" stay together.
  private static func mergeRows(_ observations: [VNRecognizedTextObservation]) -> [String] {
    var rows: [(midY: CGFloat, height: CGFloat, maxX: CGFloat, parts: [String])] = []
    for observation in observations {
      guard let text = observation.topCandidates(1).first?.string, !text.isEmpty else { continue }
      let box = observation.boundingBox
      // Same row only when the centres are within half the smaller line height and the new text
      // starts to the right. A tall box spanning two printed lines must not swallow its neighbour.
      if let last = rows.last, abs(last.midY - box.midY) < min(last.height, box.height) * 0.5, box.minX >= last.maxX - 0.01 {
        rows[rows.count - 1].parts.append(text)
        rows[rows.count - 1].maxX = box.maxX
      } else {
        rows.append((box.midY, box.height, box.maxX, [text]))
      }
    }
    return rows.map { $0.parts.joined(separator: "   ") }
  }

  /// Normalises orientation and downsizes very large photos, which speeds up OCR without losing text.
  static func prepare(_ image: UIImage, maxDimension: CGFloat = 3000) -> UIImage {
    let scale = min(1, maxDimension / max(image.size.width, image.size.height))
    let size = CGSize(width: floor(image.size.width * scale), height: floor(image.size.height * scale))
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    return UIGraphicsImageRenderer(size: size, format: format).image { _ in
      image.draw(in: CGRect(origin: .zero, size: size))
    }
  }

  static func saveJpeg(_ image: UIImage, to path: String) throws {
    guard let data = image.jpegData(compressionQuality: 0.82) else {
      throw RuntimeError("The scanned image could not be encoded.")
    }
    let url = URL(fileURLWithPath: path)
    try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
    try data.write(to: url, options: .atomic)
  }

  /// Renders up to `limit` PDF pages at roughly 200 dpi.
  static func renderPdf(at url: URL, limit: Int = 5) throws -> [UIImage] {
    guard let document = PDFDocument(url: url) else {
      throw RuntimeError("This PDF could not be opened. It may be damaged or password protected.")
    }
    var images: [UIImage] = []
    for index in 0..<min(document.pageCount, limit) {
      guard let page = document.page(at: index) else { continue }
      let bounds = page.bounds(for: .mediaBox)
      let scale: CGFloat = 200 / 72
      let size = CGSize(width: bounds.width * scale, height: bounds.height * scale)
      let format = UIGraphicsImageRendererFormat()
      format.scale = 1
      let image = UIGraphicsImageRenderer(size: size, format: format).image { context in
        UIColor.white.setFill()
        context.fill(CGRect(origin: .zero, size: size))
        context.cgContext.translateBy(x: 0, y: size.height)
        context.cgContext.scaleBy(x: scale, y: -scale)
        page.draw(with: .mediaBox, to: context.cgContext)
      }
      images.append(image)
    }
    if images.isEmpty {
      throw RuntimeError("This PDF has no pages.")
    }
    return images
  }

  /// Saves the first page and recognises every page.
  static func process(_ images: [UIImage], imagePath: String) throws -> ScanResult {
    let prepared = images.map { prepare($0) }
    guard let first = prepared.first else {
      throw RuntimeError("Nothing was scanned.")
    }
    try saveJpeg(first, to: imagePath)
    let lines = try recognize(prepared.compactMap(\.cgImage))
    return ScanResult(lines: lines, imagePath: imagePath, pageCount: Double(prepared.count))
  }
}
