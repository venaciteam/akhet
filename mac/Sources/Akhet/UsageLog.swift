import Foundation

/// Journal des relevés, même format que l'appli Windows : une ligne JSON par
/// événement, dans `~/Library/Application Support/Akhet/releves.jsonl`.
/// - relevé : `{"t":…,"7j":{"aff":72,"pct":71.1,"reset":…}}` (et `5h` s'il
///   existe) ; `aff` est le pourcentage affiché, `pct` celui de la prévision
/// - mise à jour : `{"t":…,"maj":"vers 0.2.0"}`
///
/// Que des pourcentages et des dates. Les lignes de plus de 30 jours sont
/// retirées au lancement. Les 8 dernières heures servent à la prévision
/// (`loadHistory`).
enum UsageLog {
	private static let retention: TimeInterval = 30 * 86400

	static let fileURL: URL = FileManager.default
		.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
		.appendingPathComponent("Akhet/releves.jsonl")

	static func record(_ data: UsageData) {
		var line: [String: Any] = ["t": iso(data.capturedAt)]
		for key in UsageWindowKey.allCases {
			guard let window = data.window(key) else { continue }
			// NSDecimalNumber : sans lui, 71.1 s'écrirait 71.099999999999994.
			var entry: [String: Any] = [
				"aff": window.usedPercent,
				"pct": NSDecimalNumber(string: String(format: "%.1f", window.precisePercent)),
			]
			if let reset = window.resetAt { entry["reset"] = iso(reset) }
			line[key.short] = entry
		}
		append(line)
	}

	static func recordUpdate(_ what: String) {
		append(["t": iso(Date()), "maj": what])
	}

	/// Les relevés de la fenêtre 7 jours en cours, de quoi mesurer le rythme
	/// des 8 dernières heures dès le lancement. Lecture depuis la fin, arrêtée
	/// au premier relevé assez ancien.
	static func loadHistory(now: Date = Date()) -> UsageHistory {
		guard let text = try? String(contentsOf: fileURL, encoding: .utf8) else { return UsageHistory() }
		return history(from: text, now: now)
	}

	static func history(from text: String, now: Date) -> UsageHistory {
		var history = UsageHistory()
		var points: [UsageHistory.Point] = []
		for line in text.split(separator: "\n", omittingEmptySubsequences: true).reversed() {
			guard let object = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any],
			      let window = restoredWindow(object[UsageWindowKey.sevenDay.short], now: .distantPast),
			      let resetAt = window.resetAt,
			      let stamp = object["t"] as? String,
			      let date = isoFormatter.date(from: stamp)
			else { continue }

			// Fenêtre déjà remise à zéro : ligne sautée, sans arrêter la lecture. Un relevé
			// d'une semaine passée peut suivre des plus récents (fichier du mod resté d'avant,
			// journal repris d'une autre appli).
			guard resetAt > now else { continue }
			// Semaine précédente : plus rien d'utile au-delà.
			let newest = points.first
			guard newest.map({ UsageHistory.sameWindow($0.resetAt, resetAt) }) ?? true else { break }
			points.append(.init(date: date, percent: window.precisePercent, resetAt: resetAt))
			if let newest, newest.date.timeIntervalSince(date) >= UsageHistory.span { break }
		}
		for point in points.reversed() { history.add(point) }
		return history
	}

	private static func restoredWindow(_ value: Any?, now: Date) -> UsageWindow? {
		guard let entry = value as? [String: Any],
		      let precise = (entry["pct"] as? NSNumber)?.doubleValue,
		      let resetText = entry["reset"] as? String,
		      let reset = isoFormatter.date(from: resetText),
		      reset > now
		else { return nil }

		let shown = (entry["aff"] as? NSNumber)?.intValue ?? clampPercent(precise)
		return UsageWindow(usedPercent: shown, precisePercent: precise, resetAt: reset)
	}

	/// Retire les lignes plus vieilles que la durée de conservation.
	static func prune(now: Date = Date()) {
		guard let text = try? String(contentsOf: fileURL, encoding: .utf8) else { return }

		let cutoff = now.addingTimeInterval(-retention)
		let lines = text.split(separator: "\n", omittingEmptySubsequences: true)
		let kept = lines.filter { line in
			guard let object = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any],
			      let stamp = object["t"] as? String,
			      let date = isoFormatter.date(from: stamp)
			else { return false }
			return date >= cutoff
		}
		guard kept.count != lines.count else { return }

		let rewritten = kept.map { $0 + "\n" }.joined()
		try? rewritten.write(to: fileURL, atomically: true, encoding: .utf8)
	}

	// MARK: - Écriture

	private static let isoFormatter = ISO8601DateFormatter()

	private static func iso(_ date: Date) -> String { isoFormatter.string(from: date) }

	private static func append(_ object: [String: Any]) {
		guard var line = try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys]) else {
			return
		}
		line.append(0x0A)

		let manager = FileManager.default
		if !manager.fileExists(atPath: fileURL.path) {
			try? manager.createDirectory(
				at: fileURL.deletingLastPathComponent(),
				withIntermediateDirectories: true
			)
			manager.createFile(atPath: fileURL.path, contents: nil)
		}

		guard let handle = try? FileHandle(forWritingTo: fileURL) else { return }
		defer { try? handle.close() }
		_ = try? handle.seekToEnd()
		try? handle.write(contentsOf: line)
	}
}
