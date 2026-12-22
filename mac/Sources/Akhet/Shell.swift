import Foundation

/// Lance un programme et rend sa sortie. Jamais depuis le fil de l'interface.
enum Shell {
	struct Failure: LocalizedError {
		let message: String
		var errorDescription: String? { message }
	}

	@discardableResult
	static func run(_ executable: URL, _ arguments: [String], timeout: TimeInterval = 60) throws -> String {
		let name = ([executable.lastPathComponent] + arguments.prefix(3)).joined(separator: " ")
		let process = Process()
		process.executableURL = executable
		process.arguments = arguments
		process.currentDirectoryURL = FileManager.default.homeDirectoryForCurrentUser
		process.standardInput = FileHandle.nullDevice
		let output = Pipe(), errors = Pipe()
		process.standardOutput = output
		process.standardError = errors

		do { try process.run() } catch { throw Failure(message: "\(name) : \(error.localizedDescription)") }

		let expired = Flag()
		let watchdog = DispatchWorkItem {
			guard process.isRunning else { return }
			expired.raise()
			process.terminate()
		}
		DispatchQueue.global().asyncAfter(deadline: .now() + timeout, execute: watchdog)

		// Erreurs vidées à part : un tube plein bloquerait la commande.
		let errorText = Box()
		let group = DispatchGroup()
		DispatchQueue.global().async(group: group) { errorText.data = errors.fileHandleForReading.readDataToEndOfFile() }
		let text = output.fileHandleForReading.readDataToEndOfFile()
		group.wait()
		process.waitUntilExit()
		watchdog.cancel()

		if expired.isRaised { throw Failure(message: "\(name) : pas de réponse") }
		guard process.terminationStatus == 0 else {
			let reason = String(decoding: errorText.data, as: UTF8.self)
				.split(separator: "\n").first.map(String.init) ?? "échec (code \(process.terminationStatus))"
			throw Failure(message: "\(name) : \(reason)")
		}
		return String(decoding: text, as: UTF8.self)
	}

	/// Écrit par un seul fil, lu après l'avoir attendu.
	private final class Box: @unchecked Sendable { var data = Data() }

	private final class Flag: @unchecked Sendable {
		private let lock = NSLock()
		private var value = false
		func raise() { lock.withLock { value = true } }
		var isRaised: Bool { lock.withLock { value } }
	}
}

/// `1.10.2` → [1, 10, 2], pour comparer deux versions.
func versionNumbers(_ version: String) -> [Int] {
	let numbers = version.split(whereSeparator: { ".-+".contains($0) }).prefix(3).map { Int($0) ?? 0 }
	return numbers + Array(repeating: 0, count: 3 - numbers.count)
}

func isVersion(_ a: String, olderThan b: String) -> Bool {
	versionNumbers(a).lexicographicallyPrecedes(versionNumbers(b))
}
