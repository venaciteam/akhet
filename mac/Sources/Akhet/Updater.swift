import AppKit
import CryptoKit

/// Mise à jour automatique, depuis les versions publiées sur GitHub. Même
/// fonctionnement que l'appli Windows : recherche peu après le lancement, puis
/// toutes les 12 heures ; la nouvelle version s'installe et Akhet se relance.
/// Réglage coupé : elle est seulement signalée.
@MainActor
final class Updater {
	enum State: Equatable {
		case idle
		case searching
		case available(String)
	}

	enum Outcome: Equatable {
		case upToDate
		case found(String)
		case failed(String)
	}

	struct Release: Decodable {
		struct Asset: Decodable {
			let name: String
			let browser_download_url: URL
			/// `sha256:…`, calculé par GitHub à l'envoi du fichier.
			let digest: String?
		}
		let tag_name: String
		let assets: [Asset]

		var version: String { tag_name.hasPrefix("v") ? String(tag_name.dropFirst()) : tag_name }
	}

	/// Argument de relance après une installation.
	nonisolated static let relaunchArgument = "--apres-maj"
	private nonisolated static let assetName = "Akhet-macOS.zip"
	private static let firstCheck: TimeInterval = 90
	private static let interval: TimeInterval = 12 * 3600
	/// Au-delà, une version qui ne s'installe pas n'est plus tentée toute seule.
	private static let maximumAttempts = 2

	nonisolated static let currentVersion =
		Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0"

	private(set) var state: State = .idle
	private var timer: Timer?

	/// Une nouvelle version attend un clic : réglage coupé, ou installation
	/// déjà ratée.
	var onAvailable: ((String) -> Void)?

	/// Faux tant qu'Akhet n'est pas rangé dans un dossier où il peut se
	/// remplacer : ouvert depuis l'image disque, ou déplacé par macOS dans un
	/// dossier provisoire.
	let isPossible: Bool = {
		let app = Bundle.main.bundleURL
		return app.pathExtension == "app"
			&& !app.path.contains("/AppTranslocation/")
			&& FileManager.default.isWritableFile(atPath: app.deletingLastPathComponent().path)
	}()

	private nonisolated static var feed: URL {
		#if ESSAI_MAJ
		// Pour les essais seulement : une réponse de GitHub enregistrée.
		if let path = ProcessInfo.processInfo.environment["AKHET_MAJ_SOURCE"] { return URL(fileURLWithPath: path) }
		#endif
		return URL(string: "https://api.github.com/repos/venaciteam/akhet/releases/latest")!
	}

	func start() {
		guard isPossible else { return }
		schedule(after: Self.firstCheck)
	}

	private func schedule(after delay: TimeInterval) {
		timer?.invalidate()
		let timer = Timer(timeInterval: delay, repeats: false) { [weak self] _ in
			Task { @MainActor in _ = await self?.check(requested: false) }
		}
		timer.tolerance = delay / 10
		RunLoop.main.add(timer, forMode: .common)
		self.timer = timer
	}

	/// `requested` : demandé depuis le menu, donc installé même si les mises à
	/// jour automatiques sont coupées.
	func check(requested: Bool) async -> Outcome? {
		guard isPossible, state != .searching else { return nil }
		let previous = state
		state = .searching
		schedule(after: Self.interval)

		do {
			let release = try await Self.latest()
			guard isVersion(Self.currentVersion, olderThan: release.version) else {
				state = .idle
				return .upToDate
			}
			guard requested || (Preferences.automaticUpdates && Self.countAttempt(release.version)) else {
				state = .available(release.version)
				if previous != state { onAvailable?(release.version) }
				return .found(release.version)
			}
			try await Self.install(release)
			UsageLog.recordUpdate("vers \(release.version)")
			Self.relaunch()
			return .found(release.version)
		} catch {
			UsageLog.recordUpdate("échec : \(error.localizedDescription)")
			state = previous
			return .failed(error.localizedDescription)
		}
	}

	/// Faux quand cette version a déjà échoué assez de fois : sans cela, une
	/// installation impossible relancerait Akhet en boucle.
	private static func countAttempt(_ version: String) -> Bool {
		let attempts = Preferences.updateAttempts(for: version)
		guard attempts < maximumAttempts else { return false }
		Preferences.setUpdateAttempts(attempts + 1, for: version)
		return true
	}

	// MARK: - Étapes

	private nonisolated static func latest() async throws -> Release {
		var request = URLRequest(url: feed, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
		request.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
		request.setValue("Akhet", forHTTPHeaderField: "User-Agent")
		let (data, response) = try await URLSession.shared.data(for: request)
		if let status = (response as? HTTPURLResponse)?.statusCode, status != 200 {
			throw Shell.Failure(message: "GitHub a répondu \(status)")
		}
		return try JSONDecoder().decode(Release.self, from: data)
	}

	private nonisolated static func install(_ release: Release) async throws {
		guard let asset = release.assets.first(where: { $0.name == assetName }), let digest = asset.digest else {
			throw Shell.Failure(message: "la version \(release.version) n'a pas de fichier pour Mac")
		}
		let (archive, _) = try await URLSession.shared.download(from: asset.browser_download_url)
		defer { try? FileManager.default.removeItem(at: archive) }

		let sum = SHA256.hash(data: try Data(contentsOf: archive)).map { String(format: "%02x", $0) }.joined()
		guard digest == "sha256:\(sum)" else { throw Shell.Failure(message: "fichier abîmé pendant le téléchargement") }

		// Sur le même volume que l'app : le remplacement est alors un simple renommage.
		let current = Bundle.main.bundleURL
		let manager = FileManager.default
		let workspace = try manager.url(
			for: .itemReplacementDirectory, in: .userDomainMask, appropriateFor: current, create: true
		)
		defer { try? manager.removeItem(at: workspace) }
		try Shell.run(URL(fileURLWithPath: "/usr/bin/ditto"), ["-x", "-k", archive.path, workspace.path])

		let fresh = workspace.appendingPathComponent("Akhet.app")
		let info = NSDictionary(contentsOf: fresh.appendingPathComponent("Contents/Info.plist"))
		guard info?["CFBundleIdentifier"] as? String == Bundle.main.bundleIdentifier,
		      info?["CFBundleShortVersionString"] as? String == release.version
		else { throw Shell.Failure(message: "le fichier reçu n'est pas Akhet \(release.version)") }
		try Shell.run(URL(fileURLWithPath: "/usr/bin/codesign"), ["--verify", "--strict", fresh.path])

		_ = try manager.replaceItemAt(current, withItemAt: fresh)
	}

	/// Un petit script attend la fermeture d'Akhet, puis ouvre la nouvelle version.
	private static func relaunch() {
		let process = Process()
		process.executableURL = URL(fileURLWithPath: "/bin/sh")
		process.arguments = [
			"-c", "while /bin/kill -0 \"$1\" 2>/dev/null; do /bin/sleep 0.2; done; /usr/bin/open \"$2\" --args \"$3\"",
			"akhet", String(ProcessInfo.processInfo.processIdentifier), Bundle.main.bundleURL.path, relaunchArgument,
		]
		try? process.run()
		NSApplication.shared.terminate(nil)
	}
}
