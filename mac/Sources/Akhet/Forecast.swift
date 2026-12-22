import Foundation

/// Prévision : un rythme mesuré, prolongé jusqu'au reset.
///
/// Sur 7 jours, deux rythmes :
/// - les 8 dernières heures (`recent`), la prévision principale : elle suit
///   l'usage du moment, dans un sens comme dans l'autre. C'est elle qui décide
///   de l'alerte de la barre ;
/// - la moyenne depuis le début de la semaine (`average`), en deuxième ligne
///   du menu : après une nuit calme, les 8 dernières heures annoncent que tout
///   va bien même quand la semaine est chargée.
///
/// Sur 5 heures, seulement la moyenne depuis le début de la fenêtre.
///
/// Deux règles viennent de la lecture par le mod : le calcul se fait à l'heure
/// qu'il est, et non à celle du dernier relevé, qui peut dater ; et le signal
/// d'alerte ne bascule qu'à 2 points au-delà de 100 %, les pourcentages étant
/// entiers.
struct Forecast: Equatable {
	enum Basis { case recent, average }

	enum Outcome: Equatable {
		/// 100 % atteint avant le reset, à cet instant.
		case limitReached(at: Date)
		/// Pourcentage attendu au moment du reset.
		case percentAtReset(Double)
	}

	let key: UsageWindowKey
	let basis: Basis
	let outcome: Outcome
	let resetAt: Date

	var reachesLimit: Bool {
		if case .limitReached = outcome { return true }
		return false
	}

	/// De combien le pourcentage prévu au reset doit dépasser 100 % pour allumer
	/// le signal, ou passer dessous pour l'éteindre.
	static let margin: Double = 2

	/// Temps écoulé depuis le début de la fenêtre avant de prévoir. Sur
	/// 7 jours : 8 h pour le rythme récent, le temps de le mesurer ; une
	/// journée entière pour la moyenne, que l'alternance jour / nuit
	/// fausserait avant.
	static func minimumElapsed(_ key: UsageWindowKey, _ basis: Basis) -> TimeInterval {
		switch (key, basis) {
		case (.fiveHour, _): return 30 * 60
		case (.sevenDay, .recent): return UsageHistory.span
		case (.sevenDay, .average): return 24 * 3600
		}
	}

	/// La prévision principale d'une fenêtre : celle du ⚠︎ et de la première
	/// ligne du menu.
	///
	/// `isWarning` : le signal est déjà allumé.
	static func main(
		_ key: UsageWindowKey, of data: UsageData, history: UsageHistory, now: Date = Date(), isWarning: Bool = false
	) -> Forecast? {
		guard let window = data.window(key) else { return nil }
		let threshold = isWarning ? 100 - margin : 100 + margin
		guard key == .sevenDay else { return Forecast(window, key: key, now: now, threshold: threshold) }
		let reference = window.resetAt.flatMap { history.reference(at: now, resetAt: $0) }
		return Forecast(window, key: key, now: now, basis: .recent, since: reference, threshold: threshold)
	}

	/// La moyenne de la semaine, en deuxième ligne du menu.
	static func weekAverage(of data: UsageData, now: Date = Date()) -> Forecast? {
		data.sevenDay.flatMap { Forecast($0, key: .sevenDay, now: now) }
	}

	/// `since` : d'où mesurer le rythme. Par défaut, le début de la fenêtre, où
	/// l'on était à 0 %. `threshold` : pourcentage au reset à partir duquel la
	/// limite est annoncée.
	init?(
		_ window: UsageWindow, key: UsageWindowKey, now: Date,
		basis: Basis = .average, since reference: UsageHistory.Point? = nil, threshold: Double = 100
	) {
		guard let resetAt = window.resetAt, now < resetAt else { return nil }

		let start = resetAt.addingTimeInterval(-key.duration)
		let elapsed = now.timeIntervalSince(start)
		guard elapsed >= Self.minimumElapsed(key, basis) else { return nil }

		// Rien à prolonger sous 1 %, plus rien à prévoir une fois la limite atteinte.
		let used = window.precisePercent
		guard used >= 1, used < 100 else { return nil }

		let measured = now.timeIntervalSince(reference?.date ?? start)
		guard measured > 0 else { return nil }
		// Jamais négatif : si Anthropic remettait le compteur à zéro en cours
		// de semaine, le pourcentage baisserait sans que le rythme s'inverse.
		let ratePerSecond = max(0, used - (reference?.percent ?? 0)) / measured
		let atReset = used + ratePerSecond * resetAt.timeIntervalSince(now)

		self.key = key
		self.basis = basis
		self.resetAt = resetAt
		// Dans la marge, le texte suit le signal : la limite au reset même, ou 100 %.
		if atReset > threshold, ratePerSecond > 0 {
			outcome = .limitReached(at: min(now.addingTimeInterval((100 - used) / ratePerSecond), resetAt))
		} else {
			outcome = .percentAtReset(min(atReset, 100))
		}
	}
}

extension Format {
	/// Arrondi des heures annoncées. Sur 7 jours, la demi-heure : une
	/// prévision à deux jours ne vaut pas mieux, et la minute près serait une
	/// fausse précision.
	static func forecastRounding(_ key: UsageWindowKey) -> TimeInterval {
		switch key {
		case .fiveHour: return 5 * 60
		case .sevenDay: return 30 * 60
		}
	}

	/// `À ce rythme : limite atteinte mercredi vers 20 h, 4 h avant le reset`
	/// ou `À ce rythme : environ 85% au reset`. La moyenne de la semaine dit la
	/// même chose sans l'écart avant le reset, déjà donné au-dessus.
	static func forecast(_ forecast: Forecast, now: Date = Date()) -> String {
		let rounding = forecastRounding(forecast.key)
		let isWeekAverage = forecast.key == .sevenDay && forecast.basis == .average
		let label = isWeekAverage ? "Moyenne de la semaine" : "À ce rythme"

		switch forecast.outcome {
		case .limitReached(let date):
			let rounded = round(date, to: rounding)
			// Sur 5 heures, « aujourd'hui » va de soi ; sur 7 jours, il lève
			// l'ambiguïté avec le même jour de la semaine suivante.
			let day = dayWord(rounded, now: now, sayToday: forecast.key == .sevenDay)
			let when = (day.map { "\($0) " } ?? "") + "vers \(clock(rounded))"
			if isWeekAverage { return "\(label) : limite atteinte \(when)" }

			let margin = forecast.resetAt.timeIntervalSince(date)
			let marginText = margin < rounding
				? "juste avant le reset"
				: "\(duration(margin, rounding: rounding)) avant le reset"
			return "\(label) : limite atteinte \(when), \(marginText)"

		case .percentAtReset(let value):
			return "\(label) : environ \(percent(clampPercent(value))) au reset"
		}
	}

	private static func round(_ date: Date, to interval: TimeInterval) -> Date {
		Date(timeIntervalSinceReferenceDate: (date.timeIntervalSinceReferenceDate / interval).rounded() * interval)
	}

	/// `20 h`, `20 h 30`, `0 h 05`.
	static func clock(_ date: Date) -> String {
		let parts = Calendar.current.dateComponents([.hour, .minute], from: date)
		let hour = parts.hour ?? 0
		let minute = parts.minute ?? 0
		return minute == 0 ? "\(hour) h" : String(format: "%d h %02d", hour, minute)
	}

	/// `aujourd'hui`, `demain`, ou le jour de la semaine (`mercredi`).
	private static func dayWord(_ date: Date, now: Date, sayToday: Bool) -> String? {
		let calendar = Calendar.current
		let days = calendar.dateComponents(
			[.day],
			from: calendar.startOfDay(for: now),
			to: calendar.startOfDay(for: date)
		).day ?? 0

		switch days {
		case 0: return sayToday ? "aujourd'hui" : nil
		case 1: return "demain"
		default: return weekdayFormatter.string(from: date)
		}
	}

	private static let weekdayFormatter: DateFormatter = {
		let formatter = DateFormatter()
		formatter.locale = Locale(identifier: "fr_FR")
		formatter.dateFormat = "EEEE"
		return formatter
	}()

	/// Écart lisible, arrondi comme les heures : `1 j 4 h`, `4 h 30`, `35 min`.
	private static func duration(_ seconds: TimeInterval, rounding: TimeInterval) -> String {
		let minutes = Int((seconds / rounding).rounded() * rounding / 60)
		if minutes < 60 { return "\(minutes) min" }

		let hours = minutes / 60
		let restMinutes = minutes % 60
		if hours < 24 {
			return restMinutes == 0 ? "\(hours) h" : String(format: "%d h %02d", hours, restMinutes)
		}

		let days = hours / 24
		let restHours = hours % 24
		return restHours == 0 ? "\(days) j" : "\(days) j \(restHours) h"
	}
}
