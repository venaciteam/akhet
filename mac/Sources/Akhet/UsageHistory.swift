import Foundation

/// Les relevés récents de la fenêtre 7 jours, pour mesurer le rythme des
/// 8 dernières heures. Gardés en mémoire, rechargés du journal au lancement
/// (`UsageLog.loadHistory`).
struct UsageHistory {
	struct Point: Equatable {
		let date: Date
		let percent: Double
		let resetAt: Date
	}

	/// Recul du rythme récent. Mesuré en rejouant plusieurs jours de relevés :
	/// en dessous de 8 h, la prévision change d'avis deux fois plus souvent ; à 24 h, elle met 21 h à voir un ralentissement, au
	/// lieu de 5. La justesse est la même partout.
	static let span: TimeInterval = 8 * 3600

	/// Du plus ancien au plus récent, tous de la même fenêtre.
	private(set) var points: [Point] = []

	/// L'heure de reset donnée par Claude oscille d'une seconde autour de
	/// l'heure ronde : deux relevés sont de la même fenêtre à une heure près.
	static func sameWindow(_ a: Date, _ b: Date) -> Bool { abs(a.timeIntervalSince(b)) < 3600 }

	mutating func add(_ point: Point) {
		if let last = points.last {
			if !Self.sameWindow(last.resetAt, point.resetAt) {
				points.removeAll()
			} else if point.date <= last.date {
				return
			}
		}
		points.append(point)

		// Ne sert plus : tout ce qui précède le dernier relevé vieux de 8 h.
		let edge = point.date.addingTimeInterval(-Self.span)
		if let index = points.lastIndex(where: { $0.date <= edge }), index > 0 {
			points.removeFirst(index)
		}
	}

	/// Relevé déjà noté : à l'ouverture, le fichier du mod redonne souvent le
	/// dernier du journal, qui ne garde que les secondes.
	func has(_ date: Date) -> Bool {
		points.last.map { abs($0.date.timeIntervalSince(date)) < 1 } ?? false
	}

	/// Le point d'où mesurer le rythme récent : le dernier relevé vieux d'au
	/// moins 8 h. Après une veille du Mac, il peut être plus ancien : le
	/// rythme porte alors sur toute la coupure. Sans relevé assez vieux dans
	/// cette fenêtre, `nil` : on repart de son début, où l'on était à 0 %.
	func reference(at date: Date, resetAt: Date) -> Point? {
		let edge = date.addingTimeInterval(-Self.span)
		return points.last { $0.date <= edge && Self.sameWindow($0.resetAt, resetAt) }
	}
}
