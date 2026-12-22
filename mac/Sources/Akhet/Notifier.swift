import Foundation
import UserNotifications

/// Les rares notifications d'Akhet, à propos de ses mises à jour. macOS ne
/// demande la permission qu'à la première.
enum Notifier {
	static func post(_ title: String, _ body: String) {
		let center = UNUserNotificationCenter.current()
		center.requestAuthorization(options: [.alert]) { allowed, _ in
			guard allowed else { return }
			let content = UNMutableNotificationContent()
			content.title = title
			content.body = body
			// Même identifiant : une nouvelle remplace la précédente.
			center.add(UNNotificationRequest(identifier: "maj", content: content, trigger: nil)) { _ in }
		}
	}
}
