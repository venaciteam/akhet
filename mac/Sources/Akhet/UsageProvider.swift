import Foundation

/// Sert l'état d'usage à l'interface : lit le fichier du mod et fait s'égrener
/// le compte à rebours et la prévision entre deux réponses de Claude Code.
@MainActor
final class UsageProvider {
	private static let tickInterval: TimeInterval = 5

	/// Au-delà, le chiffre est présenté comme ancien (texte atténué). Il
	/// n'arrive qu'avec une réponse de Claude Code : 90 % du temps, il a moins
	/// de 20 minutes.
	private static let staleAfter: TimeInterval = 3600

	/// À valeurs égales, le journal ne note pas chaque réponse.
	private static let logSpacing: TimeInterval = 120

	private(set) var data: UsageData?
	private var history = UsageHistory()
	private var source = UsageSource()
	private var lastLogged: UsageData?
	/// Fenêtres dont le signal d'alerte est allumé (voir `Forecast.margin`).
	private var warnings: Set<UsageWindowKey> = []
	private var timer: Timer?

	/// Appelé après chaque cycle, que la donnée ait changé ou non : le compte
	/// à rebours doit s'égrener même quand rien de neuf n'arrive.
	var onUpdate: (() -> Void)?

	var isStale: Bool {
		guard let data else { return true }
		return Date().timeIntervalSince(data.capturedAt) > Self.staleAfter
	}

	func isWarning(_ key: UsageWindowKey) -> Bool { warnings.contains(key) }

	/// La prévision au moment présent, pas à celui du relevé.
	func forecast(_ key: UsageWindowKey) -> Forecast? {
		guard let data else { return nil }
		return Forecast.main(key, of: data, history: history, isWarning: isWarning(key))
	}

	func start() {
		UsageLog.prune()
		history = UsageLog.loadHistory()

		let timer = Timer(timeInterval: Self.tickInterval, repeats: true) { [weak self] _ in
			Task { @MainActor in self?.tick() }
		}
		// Tolérance large : ce cycle n'a aucune raison de réveiller le CPU à
		// l'instant près, et la barre de menu n'y perd rien.
		timer.tolerance = 2
		RunLoop.main.add(timer, forMode: .common)
		self.timer = timer

		tick()
	}

	private func tick() {
		if let fresh = source.next() {
			let isKnown = history.has(fresh.capturedAt)
			// Fenêtre remise à zéro depuis : le point viderait l'historique de la fenêtre en cours.
			if let window = fresh.sevenDay, let resetAt = window.resetAt, !window.isExpired() {
				history.add(.init(date: fresh.capturedAt, percent: window.precisePercent, resetAt: resetAt))
			}
			if isKnown { lastLogged = fresh } else { log(fresh) }
			data = fresh
		}
		for key in UsageWindowKey.allCases {
			if forecast(key)?.reachesLimit == true { warnings.insert(key) } else { warnings.remove(key) }
		}
		onUpdate?()
	}

	private func log(_ fresh: UsageData) {
		// Fenêtres toutes remises à zéro depuis (fichier du mod resté d'une autre semaine) :
		// rien à apprendre, et la ligne arriverait après des relevés plus récents.
		let windows = UsageWindowKey.allCases.compactMap { fresh.window($0) }
		guard windows.contains(where: { !$0.isExpired() }) else { return }
		if let last = lastLogged, last.fiveHour == fresh.fiveHour, last.sevenDay == fresh.sevenDay,
		   fresh.capturedAt.timeIntervalSince(last.capturedAt) < Self.logSpacing { return }
		UsageLog.record(fresh)
		lastLogged = fresh
	}
}
