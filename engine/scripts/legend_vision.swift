// A local Vision request. Only the verified crop is opened, never the PDF.
import Foundation
import Vision

struct Line: Encodable {
    let text: String
    let confidence: Float
    let box: [Double]
}

let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = false
request.recognitionLanguages = ["en-US"]
request.minimumTextHeight = 0.006
do {
    let file = URL(fileURLWithPath: CommandLine.arguments[1])
    try VNImageRequestHandler(url: file).perform([request])
    var lines = [Line]()
    for item in (request.results ?? []).prefix(500) {
        guard let word = item.topCandidates(1).first, word.confidence >= 0.85 else { continue }
        let r = item.boundingBox
        // Vision's origin is bottom left. Use top left throughout Scholar.
        let rect = [r.minX, 1 - r.maxY, r.maxX, 1 - r.minY].map { Double($0) }
        lines.append(Line(text: word.string, confidence: word.confidence, box: rect))
    }
    FileHandle.standardOutput.write(try JSONEncoder().encode(lines))
} catch {
    // Optional OS support can be unavailable inside a sandbox.
    exit(1)
}
