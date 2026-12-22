import Foundation

/// Ce que la barre affiche : une seule fenêtre, ou les deux côte à côte.
enum DisplayMode: Equatable {
	case single(UsageWindowKey)
	case both

	var storageValue: String {
		switch self {
		case .single(let key): return key.rawValue
		case .both: return "both"
		}
	}

	init(storageValue: String?) {
		switch storageValue {
		case "both": self = .both
		case UsageWindowKey.sevenDay.rawValue: self = .single(.sevenDay)
		default: self = .single(.fiveHour)
		}
	}
}

enum Preferences {
	private static let displayModeKey = "displayMode"
	private static let barStyleKey = "barStyle"
	private static let barTintKey = "barTint"
	private static let barCountdownKey = "barCountdown"
	private static let automaticUpdatesKey = "automaticUpdates"
	private static let modOfferedKey = "modOffered"
	private static let updateAttemptsKey = "updateAttempts"

	private static var store: UserDefaults { .standard }

	static var displayMode: DisplayMode {
		get { DisplayMode(storageValue: store.string(forKey: displayModeKey)) }
		set { store.set(newValue.storageValue, forKey: displayModeKey) }
	}

	static var barStyle: BarStyle {
		get { store.string(forKey: barStyleKey).flatMap(BarStyle.init) ?? .gauge }
		set { store.set(newValue.rawValue, forKey: barStyleKey) }
	}

	static var barTint: BarTint {
		get { store.string(forKey: barTintKey).flatMap(BarTint.init) ?? .plum }
		set { store.set(newValue.rawValue, forKey: barTintKey) }
	}

	/// Temps restant avant la remise à zéro, à côté du pourcentage.
	static var barCountdown: Bool {
		get { store.object(forKey: barCountdownKey) as? Bool ?? true }
		set { store.set(newValue, forKey: barCountdownKey) }
	}

	/// Les nouvelles versions s'installent sans rien demander. Actif par défaut.
	static var automaticUpdates: Bool {
		get { store.object(forKey: automaticUpdatesKey) as? Bool ?? true }
		set { store.set(newValue, forKey: automaticUpdatesKey) }
	}

	/// Le mod a déjà été proposé : ne plus ouvrir la question au lancement.
	static var modOffered: Bool {
		get { store.bool(forKey: modOfferedKey) }
		set { store.set(newValue, forKey: modOfferedKey) }
	}

	/// Installations tentées, pour la dernière version seulement.
	static func updateAttempts(for version: String) -> Int {
		store.dictionary(forKey: updateAttemptsKey)?[version] as? Int ?? 0
	}

	static func setUpdateAttempts(_ count: Int, for version: String) {
		store.set([version: count], forKey: updateAttemptsKey)
	}
}
