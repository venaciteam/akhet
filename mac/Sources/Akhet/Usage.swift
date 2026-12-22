import Foundation

/// Les deux fenêtres de limitation d'un abonnement Claude.
enum UsageWindowKey: String, CaseIterable {
	case fiveHour = "five_hour"
	case sevenDay = "seven_day"

	/// Libellé compact, tel qu'affiché dans la barre en mode « les deux ».
	var short: String {
		switch self {
		case .fiveHour: return "5h"
		case .sevenDay: return "7j"
		}
	}

	var long: String {
		switch self {
		case .fiveHour: return "Fenêtre 5 heures"
		case .sevenDay: return "Fenêtre 7 jours"
		}
	}

	/// Durée de la fenêtre : son début se déduit du reset.
	var duration: TimeInterval {
		switch self {
		case .fiveHour: return 5 * 3600
		case .sevenDay: return 7 * 86400
		}
	}
}

struct UsageWindow: Equatable {
	/// Pourcentage affiché, en entier.
	let usedPercent: Int
	/// Pourcentage pour la prévision : au dixième si Claude Code le donne,
	/// sinon le même.
	let precisePercent: Double
	let resetAt: Date?

	/// Remise à zéro depuis le relevé : son pourcentage ne vaut plus rien.
	func isExpired(now: Date = Date()) -> Bool {
		guard let resetAt else { return false }
		return resetAt <= now
	}
}

/// Un relevé complet, tel que noté par le mod.
struct UsageData: Equatable {
	let capturedAt: Date
	let fiveHour: UsageWindow?
	let sevenDay: UsageWindow?

	func window(_ key: UsageWindowKey) -> UsageWindow? {
		switch key {
		case .fiveHour: return fiveHour
		case .sevenDay: return sevenDay
		}
	}
}

func clampPercent(_ value: Double) -> Int {
	Int(max(0, min(100, value.rounded())))
}

enum Format {
	/// Temps restant avant réinitialisation, sans espace pour tenir dans la barre.
	/// Exemples : `<1m`, `47m`, `3h56`, `2j4h`, `6j`.
	static func countdown(to date: Date?, now: Date = Date()) -> String? {
		guard let date else { return nil }

		let seconds = Int(date.timeIntervalSince(now).rounded(.down))
		// Fenêtre déjà réinitialisée : le compte à rebours n'a plus de sens, et
		// afficher « maintenant » sur un relevé vieux de deux semaines serait
		// trompeur. On n'affiche alors que le pourcentage, atténué.
		if seconds <= 0 { return nil }

		let minutes = seconds / 60
		if minutes < 1 { return "<1m" }
		if minutes < 60 { return "\(minutes)m" }

		let hours = minutes / 60
		let restMinutes = minutes % 60
		if hours < 24 { return String(format: "%dh%02d", hours, restMinutes) }

		let days = hours / 24
		let restHours = hours % 24
		return restHours == 0 ? "\(days)j" : "\(days)j\(restHours)h"
	}

	static func percent(_ value: Int) -> String { "\(value)%" }

	/// Ancienneté d'un relevé, pour la ligne d'information du menu.
	static func age(since date: Date, now: Date = Date()) -> String {
		let seconds = Int(now.timeIntervalSince(date).rounded(.down))
		if seconds < 10 { return "à l'instant" }
		if seconds < 60 { return "il y a \(seconds) s" }

		let minutes = seconds / 60
		if minutes < 60 { return "il y a \(minutes) min" }

		let hours = minutes / 60
		if hours < 24 { return "il y a \(hours) h" }

		let days = hours / 24
		return "il y a \(days) j"
	}
}
