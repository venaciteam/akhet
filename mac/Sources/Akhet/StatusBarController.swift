import AppKit
import ServiceManagement

/// L'élément de barre de menu et son menu déroulant.
///
/// Le style et la couleur se choisissent dans « Apparence » ; « Texte » en
/// neutre se fond dans les autres éléments de la barre.
@MainActor
final class StatusBarController: NSObject, NSMenuDelegate {
	private let statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
	private let provider: UsageProvider
	private let updater: Updater

	/// `nil` : vérification ou opération en cours.
	private var modStatus: ClaudeMod.Status?

	/// Dernier contenu dessiné : le cycle repasse toutes les 5 secondes.
	private var shown: BarContent?

	init(provider: UsageProvider, updater: Updater) {
		self.provider = provider
		self.updater = updater
		super.init()

		let menu = NSMenu()
		menu.delegate = self
		statusItem.menu = menu

		provider.onUpdate = { [weak self] in self?.render() }
		updater.onAvailable = { version in
			Notifier.post("Mise à jour disponible", "La version \(version) peut être installée depuis le menu.")
		}
		render()
		checkMod(atLaunch: true)
	}

	// MARK: - Titre de la barre

	private func render() {
		guard let button = statusItem.button else { return }

		// La barre de menu suit le fond d'écran, pas le thème de l'app.
		let isDark = button.effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
		let fresh = content(isDarkBar: isDark)
		guard fresh != shown else { return }
		shown = fresh
		button.attributedTitle = fresh.title
		button.setAccessibilityLabel(fresh.spoken)
	}

	private func content(isDarkBar: Bool) -> BarContent {
		func icon(_ percent: Int?, isWarning: Bool) -> BarIcon {
			BarIcon(
				style: Preferences.barStyle,
				tint: Preferences.barTint,
				percent: percent,
				isStale: percent == nil || provider.isStale,
				isWarning: isWarning,
				isDarkBar: isDarkBar
			)
		}

		let isBoth = Preferences.displayMode == .both
		let segments = shownWindows().map { key, window in
			BarContent.Segment(
				prefix: isBoth ? key.short : nil,
				icon: icon(window.usedPercent, isWarning: provider.isWarning(key)),
				countdown: Preferences.barCountdown ? Format.countdown(to: window.resetAt) : nil
			)
		}
		return BarContent(segments: segments.isEmpty ? [.init(icon: icon(nil, isWarning: false))] : segments)
	}

	/// Les fenêtres à montrer, sans celles remises à zéro depuis le relevé :
	/// leur chiffre ne vaut plus.
	private func shownWindows() -> [(UsageWindowKey, UsageWindow)] {
		guard let data = provider.data else { return [] }

		var keys = UsageWindowKey.allCases
		if case .single(let key) = Preferences.displayMode {
			// Certains comptes n'ont pas de fenêtre 5 heures : l'autre prend sa place.
			keys = Array(([key] + keys.filter { $0 != key }).filter { data.window($0) != nil }.prefix(1))
		}
		return keys.compactMap { key in data.window(key).map { (key, $0) } }.filter { !$0.1.isExpired() }
	}

	// MARK: - Menu

	func menuNeedsUpdate(_ menu: NSMenu) {
		menu.removeAllItems()

		for key in UsageWindowKey.allCases {
			menu.addItem(windowItem(key))
			for item in forecastItems(key) { menu.addItem(item) }
		}

		menu.addItem(.separator())
		menu.addItem(header("Afficher dans la barre"))
		menu.addItem(modeItem("Fenêtre 5 heures", mode: .single(.fiveHour)))
		menu.addItem(modeItem("Fenêtre 7 jours", mode: .single(.sevenDay)))
		menu.addItem(modeItem("Les deux", mode: .both))
		let appearance = NSMenuItem(title: "Apparence", action: nil, keyEquivalent: "")
		appearance.submenu = appearanceMenu()
		menu.addItem(appearance)

		menu.addItem(.separator())
		menu.addItem(header(statusLine()))
		menu.addItem(modItem())

		menu.addItem(.separator())
		let login = action("Ouvrir au démarrage", #selector(toggleLaunchAtLogin(_:)))
		login.state = SMAppService.mainApp.status == .enabled ? .on : .off
		menu.addItem(login)
		if updater.isPossible {
			let automatic = action("Mises à jour automatiques", #selector(toggleAutomaticUpdates(_:)))
			automatic.state = Preferences.automaticUpdates ? .on : .off
			menu.addItem(automatic)
			switch updater.state {
			case .searching: menu.addItem(header("Recherche d'une mise à jour…"))
			case .available(let version): menu.addItem(action("Installer la version \(version)", #selector(update(_:))))
			case .idle: menu.addItem(action("Rechercher une mise à jour", #selector(update(_:))))
			}
		}

		menu.addItem(.separator())
		menu.addItem(header("Akhet \(Updater.currentVersion)"))
		menu.addItem(NSMenuItem(title: "Quitter", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"))
	}

	private func action(_ title: String, _ selector: Selector) -> NSMenuItem {
		let item = NSMenuItem(title: title, action: selector, keyEquivalent: "")
		item.target = self
		return item
	}

	/// Ligne d'information sur une fenêtre. Cliquable : elle sélectionne aussi
	/// cette fenêtre comme celle affichée dans la barre.
	private func windowItem(_ key: UsageWindowKey) -> NSMenuItem {
		let item = action("", #selector(selectWindow(_:)))
		item.representedObject = key.rawValue

		guard let window = provider.data?.window(key) else {
			item.title = "\(key.long) — en attente"
			item.isEnabled = false
			return item
		}
		if window.isExpired() {
			item.title = "\(key.long) — remise à zéro, en attente d'une réponse"
			return item
		}

		var text = "\(key.long) — \(Format.percent(window.usedPercent)) utilisé"
		if let countdown = Format.countdown(to: window.resetAt) {
			text += " · reset dans \(countdown)"
		}
		item.title = text
		return item
	}

	/// Ligne « À ce rythme… » sous la fenêtre, en gris, suivie sur 7 jours de
	/// la moyenne de la semaine. Absentes tant que la fenêtre n'a pas assez de
	/// recul pour une prévision honnête.
	private func forecastItems(_ key: UsageWindowKey) -> [NSMenuItem] {
		guard let data = provider.data else { return [] }

		var forecasts = [provider.forecast(key)]
		if key == .sevenDay { forecasts.append(Forecast.weekAverage(of: data)) }
		return forecasts.compactMap { $0 }.map { forecast in
			let item = header(Format.forecast(forecast))
			item.indentationLevel = 1
			return item
		}
	}

	private func modeItem(_ title: String, mode: DisplayMode) -> NSMenuItem {
		let item = action(title, #selector(selectMode(_:)))
		item.representedObject = mode.storageValue
		item.state = Preferences.displayMode == mode ? .on : .off
		item.indentationLevel = 1
		return item
	}

	private func appearanceMenu() -> NSMenu {
		let menu = NSMenu()
		menu.addItem(header("Style"))
		for style in BarStyle.allCases {
			let item = action(style.title, #selector(selectStyle(_:)))
			item.representedObject = style.rawValue
			item.state = Preferences.barStyle == style ? .on : .off
			menu.addItem(item)
		}
		menu.addItem(.separator())
		menu.addItem(header("Couleur"))
		for tint in BarTint.allCases {
			let item = action(tint.title, #selector(selectTint(_:)))
			item.representedObject = tint.rawValue
			item.state = Preferences.barTint == tint ? .on : .off
			menu.addItem(item)
		}
		menu.addItem(.separator())
		let countdown = action("Temps restant à côté", #selector(toggleCountdown(_:)))
		countdown.state = Preferences.barCountdown ? .on : .off
		menu.addItem(countdown)
		return menu
	}

	private func header(_ text: String) -> NSMenuItem {
		let item = NSMenuItem(title: text, action: nil, keyEquivalent: "")
		item.isEnabled = false
		item.attributedTitle = NSAttributedString(
			string: text,
			attributes: [
				.font: NSFont.systemFont(ofSize: NSFont.smallSystemFontSize),
				.foregroundColor: NSColor.secondaryLabelColor,
			]
		)
		return item
	}

	/// Fraîcheur du chiffre affiché, ou la raison de son absence.
	private func statusLine() -> String {
		if let data = provider.data {
			return "Dernière réponse de Claude Code · \(Format.age(since: data.capturedAt))"
		}
		return modStatus == .absent ? "Mod à ajouter à Claude Code" : "En attente d'une réponse de Claude Code"
	}

	private func modItem() -> NSMenuItem {
		switch modStatus {
		case nil: return header("Mod de Claude Code : un instant…")
		case .noClaude: return header("Claude Code est introuvable sur cet ordinateur")
		case .absent: return action("Ajouter le mod à Claude Code", #selector(installMod(_:)))
		case .outdated: return action("Mettre à jour le mod de Claude Code", #selector(installMod(_:)))
		case .unreadable: return action("Réparer le mod de Claude Code", #selector(installMod(_:)))
		case .installed: return action("Retirer le mod de Claude Code", #selector(uninstallMod(_:)))
		}
	}

	// MARK: - Mod de Claude Code

	/// Les commandes de Claude Code prennent quelques secondes : jamais sur le
	/// fil de l'interface.
	private func checkMod(atLaunch: Bool = false) {
		modStatus = nil
		Task {
			let status = await Task.detached { ClaudeMod.status() }.value
			modStatus = status
			render()
			guard atLaunch else { return }

			if status == .absent, !Preferences.modOffered {
				Preferences.modOffered = true
				if offerMod() { changeMod(requested: true, "ajouté") { try ClaudeMod.install() } }
			} else if status == .outdated, Preferences.automaticUpdates {
				// Livré avec une nouvelle version d'Akhet : même règle qu'elle.
				changeMod(requested: false, "mis à jour") { try ClaudeMod.install() }
			}
		}
	}

	private func changeMod(requested: Bool, _ verb: String, _ work: @escaping @Sendable () throws -> Void) {
		modStatus = nil
		Task {
			let failure = await Task.detached { () -> String? in
				do { try work(); return nil } catch { return error.localizedDescription }
			}.value
			if requested {
				if let failure {
					alert("Le mod n'a pas pu être \(verb)", failure)
				} else if verb == "retiré" {
					alert("Mod retiré de Claude Code", "Akhet ne reçoit plus de nouveau chiffre.")
				} else {
					alert("Mod \(verb)", "Le chiffre arrive avec la première réponse d'une nouvelle session de Claude Code.")
				}
			}
			checkMod()
		}
	}

	/// La question du premier lancement.
	private func offerMod() -> Bool {
		let question = NSAlert()
		question.messageText = "Ajouter le mod d'Akhet à Claude Code ?"
		question.informativeText = "Akhet reçoit ses chiffres d'un petit mod ajouté à Claude Code. À chaque réponse, "
			+ "il note la part utilisée de l'abonnement et l'heure de remise à zéro, rien d'autre. "
			+ "Il se retire à tout moment depuis le menu d'Akhet."
		question.addButton(withTitle: "Ajouter")
		question.addButton(withTitle: "Plus tard")
		NSApplication.shared.activate(ignoringOtherApps: true)
		return question.runModal() == .alertFirstButtonReturn
	}

	private func alert(_ title: String, _ text: String) {
		let alert = NSAlert()
		alert.messageText = title
		alert.informativeText = text
		NSApplication.shared.activate(ignoringOtherApps: true)
		alert.runModal()
	}

	// MARK: - Actions

	@objc private func selectWindow(_ sender: NSMenuItem) {
		guard let raw = sender.representedObject as? String,
		      let key = UsageWindowKey(rawValue: raw)
		else { return }

		Preferences.displayMode = .single(key)
		render()
	}

	@objc private func selectMode(_ sender: NSMenuItem) {
		guard let raw = sender.representedObject as? String else { return }
		Preferences.displayMode = DisplayMode(storageValue: raw)
		render()
	}

	@objc private func selectStyle(_ sender: NSMenuItem) {
		guard let style = (sender.representedObject as? String).flatMap(BarStyle.init) else { return }
		Preferences.barStyle = style
		render()
	}

	@objc private func selectTint(_ sender: NSMenuItem) {
		guard let tint = (sender.representedObject as? String).flatMap(BarTint.init) else { return }
		Preferences.barTint = tint
		render()
	}

	@objc private func toggleCountdown(_ sender: NSMenuItem) {
		Preferences.barCountdown.toggle()
		render()
	}

	@objc private func installMod(_ sender: NSMenuItem) {
		changeMod(requested: true, modStatus == .absent ? "ajouté" : "mis à jour") { try ClaudeMod.install() }
	}

	@objc private func uninstallMod(_ sender: NSMenuItem) {
		changeMod(requested: true, "retiré") { try ClaudeMod.uninstall() }
	}

	@objc private func toggleAutomaticUpdates(_ sender: NSMenuItem) {
		Preferences.automaticUpdates.toggle()
		if Preferences.automaticUpdates {
			Task { _ = await updater.check(requested: false) }
		}
	}

	@objc private func update(_ sender: NSMenuItem) {
		Task {
			switch await updater.check(requested: true) {
			case .upToDate: alert("Akhet est à jour", "Version \(Updater.currentVersion).")
			case .failed(let reason): alert("Mise à jour impossible", reason)
			case .found, nil: break
			}
		}
	}

	/// `SMAppService` est le mécanisme moderne (macOS 13+). Il peut refuser une
	/// app signée à la volée : on le dit franchement plutôt que de laisser
	/// croire que le réglage a pris.
	@objc private func toggleLaunchAtLogin(_ sender: NSMenuItem) {
		let service = SMAppService.mainApp
		do {
			if service.status == .enabled {
				try service.unregister()
			} else {
				try service.register()
			}
		} catch {
			alert("Réglage du démarrage impossible", error.localizedDescription)
		}
	}
}
