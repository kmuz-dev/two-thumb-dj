// Song understanding with Apple's MusicUnderstanding framework (macOS 27 / iOS 27).
// Usage: apple-mu <out-dir> <audio files...>   writes <out-dir>/<name>.json, all times in seconds.
import AVFoundation
import Foundation
import MusicUnderstanding

func simplify(_ x: Any) -> Any {
  if let d = x as? [String: Any] {
    if let v = d["value"] as? Double, let t = d["timescale"] as? Double { return v / t }
    return d.mapValues(simplify)
  }
  if let a = x as? [Any] { return a.map(simplify) }
  return x
}

let args = CommandLine.arguments
let encoder = JSONEncoder()
// A silent opening has a loudness of minus infinity, which plain JSON cannot hold.
encoder.nonConformingFloatEncodingStrategy = .convertToString(positiveInfinity: "inf", negativeInfinity: "-inf", nan: "nan")
var failed = false
for path in args[2...] {
  let url = URL(fileURLWithPath: path)
  let out = URL(fileURLWithPath: args[1]).appendingPathComponent(url.deletingPathExtension().lastPathComponent + ".json")
  do {
    let result = try await MusicUnderstandingSession(asset: AVURLAsset(url: url)).analyze()
    var json = try JSONSerialization.jsonObject(with: encoder.encode(result)) as! [String: Any]
    json["structurePredictions"] = nil
    json["pace"] = nil
    if var activity = json["instrumentActivity"] as? [String: Any] { activity["activity"] = nil; json["instrumentActivity"] = activity }
    if var loud = json["loudness"] as? [String: Any] { loud["momentary"] = nil; loud["shortTerm"] = nil; json["loudness"] = loud }
    try JSONSerialization.data(withJSONObject: simplify(json)).write(to: out)
  } catch {
    failed = true
    FileHandle.standardError.write("ERR \(url.lastPathComponent) \(error)\n".data(using: .utf8)!)
  }
}
exit(failed ? 1 : 0)
