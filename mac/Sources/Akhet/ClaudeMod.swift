import Foundation

/// Le mod d'Akhet dans Claude Code : le poser, le mettre à jour, le retirer.
///
/// Tout passe par les commandes officielles `claude plugin` : Akhet ne modifie
/// jamais lui-même les réglages de Claude Code. Le mod est copié dans
/// `~/.claude/akhet-mod` avant d'être déclaré, car Claude Code le lit à cet
/// endroit. Mêmes règles dans `windows/src/mod_claude.rs` et
/// `streamdeck/…/lib/claude-mod.js`.
enum ClaudeMod {
	enum Status: Equatable {
		/// Claude Code n'est pas sur cet ordinateur.
		case noClaude
		case absent
		/// Posé dans une version plus ancienne que celle d'Akhet, ou mal placé.
		case outdated
		case installed
		/// La commande `claude` n'a pas répondu.
		case unreadable
	}

	private static let id = "akhet@akhet"
	private static let marketplace = "akhet"
	static let folder = UsageSource.claudeFolder.appendingPathComponent("akhet-mod")

	private static var bundled: URL? { Bundle.main.resourceURL?.appendingPathComponent("mod") }

	private static func version(of mod: URL?) -> String? {
		guard let file = mod?.appendingPathComponent(".claude-plugin/plugin.json"),
		      let raw = try? Data(contentsOf: file),
		      let manifest = (try? JSONSerialization.jsonObject(with: raw)) as? [String: Any]
		else { return nil }
		return manifest["version"] as? String
	}

	// MARK: - Commande `claude`

	/// Le CLI installé d'abord ; à défaut, celui que l'app de bureau embarque.
	static func locate() -> URL? {
		let manager = FileManager.default
		let home = manager.homeDirectoryForCurrentUser
		let candidates = [
			home.appendingPathComponent(".local/bin/claude"),
			URL(fileURLWithPath: "/opt/homebrew/bin/claude"),
			URL(fileURLWithPath: "/usr/local/bin/claude"),
		]
		if let found = candidates.first(where: { manager.isExecutableFile(atPath: $0.path) }) { return found }

		// …/Claude/claude-code/<version>/<empreinte>/claude.app/Contents/MacOS/claude
		let embedded = home.appendingPathComponent("Library/Application Support/Claude/claude-code")
		let versions = children(of: embedded).sorted { isVersion($1.lastPathComponent, olderThan: $0.lastPathComponent) }
		for version in versions {
			for build in children(of: version) + [version] {
				let binary = build.appendingPathComponent("claude.app/Contents/MacOS/claude")
				if manager.isExecutableFile(atPath: binary.path) { return binary }
			}
		}
		return nil
	}

	private static func children(of folder: URL) -> [URL] {
		((try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []).map { folder.appendingPathComponent($0) }
	}

	private static func list(_ claude: URL, _ arguments: [String]) throws -> [[String: Any]] {
		let text = try Shell.run(claude, arguments)
		guard let entries = (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [[String: Any]] else {
			throw Shell.Failure(message: "réponse de claude illisible")
		}
		return entries
	}

	private static func entry(_ claude: URL, _ id: String) throws -> [String: Any]? {
		try list(claude, ["plugin", "list", "--json"]).first { $0["id"] as? String == id }
	}

	// MARK: - Décision

	/// Un autre outil Akhet, plus récent, a pu poser un mod plus récent : on n'y
	/// touche pas.
	static func judge(_ entry: [String: Any]?, bundled: String, folder: URL) -> Status {
		guard let entry, entry["enabled"] as? Bool != false else { return .absent }
		let version = entry["version"] as? String ?? ""
		let source = URL(fileURLWithPath: entry["readFromFolder"] as? String ?? "/").standardizedFileURL.path
		if isVersion(version, olderThan: bundled) || source != folder.standardizedFileURL.path { return .outdated }
		return .installed
	}

	static func status() -> Status {
		guard let claude = locate() else { return .noClaude }
		guard let version = version(of: bundled) else { return .unreadable }
		do {
			return judge(try entry(claude, id), bundled: version, folder: folder)
		} catch {
			return .unreadable
		}
	}

	// MARK: - Actions

	/// Pose, répare ou met à jour : la même suite vaut pour les trois.
	static func install() throws {
		guard let claude = locate() else { throw Shell.Failure(message: "Claude Code est introuvable") }
		guard let source = bundled, let version = version(of: source) else {
			throw Shell.Failure(message: "le mod manque dans Akhet")
		}
		if judge(try entry(claude, id), bundled: version, folder: folder) == .installed { return }

		// Réactiver un mod plus récent que celui d'Akhet ne doit pas l'écraser.
		let onDisk = self.version(of: folder)
		if onDisk == nil || !isVersion(version, olderThan: onDisk ?? "") {
			let manager = FileManager.default
			try manager.createDirectory(at: UsageSource.claudeFolder, withIntermediateDirectories: true)
			if manager.fileExists(atPath: folder.path) { try manager.removeItem(at: folder) }
			try manager.copyItem(at: source, to: folder)
		}

		try Shell.run(claude, ["plugin", "marketplace", "add", folder.path])
		if let entry = try entry(claude, id) {
			if isVersion(entry["version"] as? String ?? "", olderThan: version) {
				try Shell.run(claude, ["plugin", "update", id])
			}
			if entry["enabled"] as? Bool == false { try Shell.run(claude, ["plugin", "enable", id]) }
		} else {
			try Shell.run(claude, ["plugin", "install", id, "--scope", "user"])
		}
	}

	/// Chaque commande échoue quand sa cible n'est plus là : on regarde avant.
	static func uninstall() throws {
		guard let claude = locate() else { throw Shell.Failure(message: "Claude Code est introuvable") }
		if try entry(claude, id) != nil {
			try Shell.run(claude, ["plugin", "uninstall", id, "--scope", "user"])
		}
		let marketplaces = try list(claude, ["plugin", "marketplace", "list", "--json"])
		if marketplaces.contains(where: { $0["name"] as? String == marketplace }) {
			try Shell.run(claude, ["plugin", "marketplace", "remove", marketplace])
		}
		if FileManager.default.fileExists(atPath: folder.path) { try FileManager.default.removeItem(at: folder) }
	}
}
