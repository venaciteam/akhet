import AppKit
import UserNotifications

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, UNUserNotificationCenterDelegate {
	private let provider = UsageProvider()
	private let updater = Updater()
	private var controller: StatusBarController?

	func applicationDidFinishLaunching(_ notification: Notification) {
		UNUserNotificationCenter.current().delegate = self
		controller = StatusBarController(provider: provider, updater: updater)
		provider.start()
		updater.start()
		if CommandLine.arguments.contains(Updater.relaunchArgument) {
			Notifier.post("Akhet a été mis à jour", "Version \(Updater.currentVersion) installée.")
		}
	}

	/// Afficher la notification même si macOS considère l'appli au premier
	/// plan (menu ouvert, par exemple).
	nonisolated func userNotificationCenter(
		_ center: UNUserNotificationCenter,
		willPresent notification: UNNotification,
		withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
	) {
		completionHandler([.banner])
	}
}

/// `--etat` : ce que dit le fichier du mod, la prévision, et l'état du mod.
func printState() {
	print("Akhet \(Updater.currentVersion)")
	print("Claude Code : \(ClaudeMod.locate()?.path ?? "introuvable")")
	print("Mod : \(ClaudeMod.status())")
	print("Journal : \(UsageLog.fileURL.path)")

	var source = UsageSource()
	guard let data = source.next() else { return print("Aucun relevé lisible.") }
	print("Relevé \(Format.age(since: data.capturedAt))")

	var history = UsageLog.loadHistory()
	if let window = data.sevenDay, let resetAt = window.resetAt, !window.isExpired() {
		history.add(.init(date: data.capturedAt, percent: window.precisePercent, resetAt: resetAt))
	}
	for key in UsageWindowKey.allCases {
		guard let window = data.window(key) else {
			print("  \(key.short) : non donnée par Claude")
			continue
		}
		if window.isExpired() {
			print("  \(key.short) : remise à zéro depuis")
			continue
		}
		let precise = String(format: "%.1f", window.precisePercent)
		let reset = Format.countdown(to: window.resetAt) ?? "inconnu"
		print("  \(key.short) : \(Format.percent(window.usedPercent)) (précis : \(precise)) · reset dans \(reset)")
		let average = key == .sevenDay ? Forecast.weekAverage(of: data) : nil
		let forecasts = [Forecast.main(key, of: data, history: history), average].compactMap { $0 }
		for forecast in forecasts { print("       \(Format.forecast(forecast))") }
		if forecasts.isEmpty { print("       pas de prévision (trop tôt dans la fenêtre, ou moins de 1 %)") }
	}
}

if CommandLine.arguments.contains("--etat") {
	printState()
	exit(0)
}

// `--mod poser` et `--mod retirer` : la même chose que le menu.
if let index = CommandLine.arguments.firstIndex(of: "--mod") {
	do {
		switch CommandLine.arguments.dropFirst(index + 1).first {
		case "poser": try ClaudeMod.install()
		case "retirer": try ClaudeMod.uninstall()
		default: throw Shell.Failure(message: "à préciser : poser ou retirer")
		}
		print("mod : \(ClaudeMod.status())")
		exit(0)
	} catch {
		print("échec : \(error.localizedDescription)")
		exit(1)
	}
}

// `--apercu <image.png>` : tous les styles de la barre, sur barre sombre et claire.
if let index = CommandLine.arguments.firstIndex(of: "--apercu") {
	do {
		let path = CommandLine.arguments.dropFirst(index + 1).first ?? "apercu.png"
		try BarPreview.write(to: URL(fileURLWithPath: path))
		print(path)
		exit(0)
	} catch {
		print("échec : \(error.localizedDescription)")
		exit(1)
	}
}

let application = NSApplication.shared
// Agent : pas d'icône dans le Dock, pas de menu d'application.
application.setActivationPolicy(.accessory)

// Le code de premier niveau n'est pas isolé au thread principal en mode Swift 5,
// alors qu'il s'y exécute bel et bien : on l'affirme au compilateur.
let delegate = MainActor.assumeIsolated { AppDelegate() }
application.delegate = delegate
application.run()
