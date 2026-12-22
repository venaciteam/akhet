import Foundation

/// Lecture de `~/.claude/usage-snapshot.json`, écrit par le mod d'Akhet dans
/// Claude Code. Un simple fichier local : aucune requête, aucun jeton.
struct UsageSource {
	/// Toujours sous le dossier personnel, comme dans le mod : une app ouverte
	/// par macOS ne connaît pas le `CLAUDE_CONFIG_DIR` d'un terminal.
	static let claudeFolder = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".claude")
	static let fileURL = claudeFolder.appendingPathComponent("usage-snapshot.json")

	struct Reading {
		let data: UsageData
		let isFromMod: Bool
	}

	private var modifiedAt: Date?
	private var last: UsageData?

	/// Le relevé, seulement s'il est nouveau depuis le dernier appel.
	mutating func next() -> UsageData? {
		let attributes = try? FileManager.default.attributesOfItem(atPath: Self.fileURL.path)
		guard let modified = attributes?[.modificationDate] as? Date, modified != modifiedAt,
		      let raw = try? Data(contentsOf: Self.fileURL),
		      // Lu pendant une écriture : illisible cette fois, repris au cycle suivant.
		      let reading = Self.parse(raw)
		else { return nil }

		modifiedAt = modified
		return accept(reading)
	}

	mutating func accept(_ reading: Reading) -> UsageData? {
		let data = reading.data
		if let last {
			// Une ligne d'état de terminal réécrit les mêmes valeurs sans cesse :
			// sa date ne prouve pas qu'une réponse est arrivée. Celle du mod, si.
			let same = last.fiveHour == data.fiveHour && last.sevenDay == data.sevenDay
			if data.capturedAt <= last.capturedAt || (same && !reading.isFromMod) { return nil }
		}
		last = data
		return data
	}

	static func parse(_ raw: Data, now: Date = Date()) -> Reading? {
		guard let root = (try? JSONSerialization.jsonObject(with: raw)) as? [String: Any],
		      let stamp = (root["capturedAt"] as? NSNumber)?.doubleValue
		else { return nil }

		var capturedAt = Date(timeIntervalSince1970: stamp / 1000)
		// Une horloge remise à l'heure ne doit pas figer l'affichage dans le futur.
		if capturedAt.timeIntervalSince(now) > 60 { capturedAt = now }

		let five = window(root[UsageWindowKey.fiveHour.rawValue])
		let seven = window(root[UsageWindowKey.sevenDay.rawValue])
		guard five != nil || seven != nil else { return nil }
		return Reading(
			data: UsageData(capturedAt: capturedAt, fiveHour: five, sevenDay: seven),
			isFromMod: root["source"] as? String == "mod"
		)
	}

	private static func window(_ value: Any?) -> UsageWindow? {
		guard let entry = value as? [String: Any],
		      let used = (entry["usedPercent"] as? NSNumber)?.doubleValue, used.isFinite
		else { return nil }

		let precise = (entry["precisePercent"] as? NSNumber)?.doubleValue ?? used
		let reset = (entry["resetAt"] as? NSNumber)?.doubleValue ?? 0
		return UsageWindow(
			usedPercent: clampPercent(used),
			precisePercent: max(0, min(100, precise)),
			resetAt: reset > 0 ? Date(timeIntervalSince1970: reset / 1000) : nil
		)
	}
}
