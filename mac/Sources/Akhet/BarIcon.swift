import AppKit

/// Forme de l'élément de la barre, choisie dans le menu « Apparence ». Les
/// mêmes que sur Windows, où la pastille, trop large, devient un chiffre
/// au-dessus d'une barre.
enum BarStyle: String, CaseIterable {
	case text = "texte"
	case square = "carre"
	/// Carré qui se remplit par le bas.
	case gauge = "jauge"
	/// Rectangle qui se remplit de gauche à droite.
	case pill = "pastille"
	/// Anneau qui se ferme autour du chiffre.
	case ring = "anneau"

	var title: String {
		switch self {
		case .text: return "Texte"
		case .square: return "Carré"
		case .gauge: return "Carré-jauge"
		case .pill: return "Pastille"
		case .ring: return "Anneau"
		}
	}
}

enum BarTint: String, CaseIterable {
	case neutral = "neutre"
	case plum = "prune"
	case blue = "bleu"
	case green = "vert"

	var title: String {
		switch self {
		case .neutral: return "Neutre"
		case .plum: return "Prune"
		case .blue: return "Bleu"
		case .green: return "Vert"
		}
	}
}

/// Le chiffre d'une fenêtre dans l'un des styles.
///
/// - gris quand le relevé date ;
/// - orange quand, à ce rythme, la limite tombe avant le reset ; un carré
///   neutre ou gris garde sa couleur et prend un coin orange, le texte neutre
///   garde son ⚠︎ ;
/// - rouge à 100 %, sauf en neutre.
///
/// Règles et couleurs identiques à `windows/src/icone.rs`.
struct BarIcon: Equatable {
	var style: BarStyle
	var tint: BarTint
	/// `nil` sans chiffre valable : « – ».
	var percent: Int?
	var isStale: Bool
	var isWarning: Bool
	var isDarkBar: Bool

	/// Une couleur du menu, ou celle d'une alerte.
	struct Tone: Equatable {
		/// Partie vide sous un chiffre blanc.
		let deep: Int
		let fill: Int
		/// Texte, sur barre sombre et sur barre claire.
		let onDark: Int
		let onLight: Int
		/// Partie vide d'un anneau, sur barre claire.
		let pale: Int

		static let plum = Tone(deep: 0x45205A, fill: 0x9A45B5, onDark: 0xD686E8, onLight: 0x7A3096, pale: 0xE2CBEB)
		static let blue = Tone(deep: 0x173A66, fill: 0x2B6CB8, onDark: 0x86B8F2, onLight: 0x1F5AA0, pale: 0xC3D7EE)
		static let green = Tone(deep: 0x1B4630, fill: 0x2A8150, onDark: 0x74CF98, onLight: 0x1F6B40, pale: 0xBFE0CC)
		static let orange = Tone(deep: 0x5C2F08, fill: 0xB85A08, onDark: 0xF5A04A, onLight: 0xA84E00, pale: 0xF1D3B3)
		static let red = Tone(deep: 0x5E1A1A, fill: 0xC23434, onDark: 0xF58A8A, onLight: 0xB02A2A, pale: 0xF0C6C6)
	}

	/// La pastille suit les règles des carrés : son chiffre est posé dessus.
	private var isFilledShape: Bool { style == .square || style == .gauge || style == .pill }

	/// Coin orange : le carré n'a pas la couleur de l'alerte.
	var hasCorner: Bool { isWarning && isFilledShape && (isStale || tint == .neutral) }

	/// `nil` : noir, blanc et gris.
	var tone: Tone? {
		if isStale { return nil }
		let color: Tone
		switch tint {
		case .neutral: return isWarning && style == .ring ? .orange : nil
		case .plum: color = .plum
		case .blue: color = .blue
		case .green: color = .green
		}
		if let percent, percent >= 100 { return .red }
		return isWarning ? .orange : color
	}

	// MARK: - Couleurs

	/// Partie vide, partie remplie, chiffre.
	private var palette: (track: Int, fill: Int, ink: Int) {
		// Le chiffre à même la barre de menu, comme le reste de celle-ci.
		let plain = isStale ? 0x8A8A8A : (isDarkBar ? 0xFFFFFF : 0x1F1F1F)

		if style == .ring {
			if let tone { return (isDarkBar ? tone.deep : tone.pale, tone.fill, plain) }
			switch (isDarkBar, isStale) {
			case (true, false): return (0x55555A, 0xFFFFFF, plain)
			case (true, true): return (0x4A4A4A, 0x8A8A8A, plain)
			case (false, false): return (0xB4B4B8, 0x1F1F1F, plain)
			case (false, true): return (0xCFCFCF, 0x9A9A9A, plain)
			}
		}
		if let tone { return (tone.deep, tone.fill, 0xFFFFFF) }
		if style == .square {
			switch (isDarkBar, isStale) {
			case (true, false): return (0, 0xFFFFFF, 0x1C1C1C)
			case (true, true): return (0, 0x8A8A8A, 0x1C1C1C)
			case (false, false): return (0, 0x1F1F1F, 0xFFFFFF)
			case (false, true): return (0, 0x9A9A9A, 0xFFFFFF)
			}
		}
		// Deux gris proches : le chiffre se lit d'une seule couleur, même quand
		// le niveau passe au milieu.
		switch (isDarkBar, isStale) {
		case (true, false): return (0x3C3C40, 0x76767C, 0xFFFFFF)
		case (true, true): return (0x383838, 0x565656, 0xA0A0A0)
		case (false, false): return (0xD2D2D6, 0x9E9EA4, 0x1F1F1F)
		case (false, true): return (0xDEDEDE, 0xC6C6C6, 0x7E7E7E)
		}
	}

	/// Couleur du pourcentage en style texte ; `nil` : celle de la barre.
	var textColor: NSColor? { tone.map { NSColor(hex: isDarkBar ? $0.onDark : $0.onLight) } }

	// MARK: - Dessin

	private var size: NSSize {
		switch style {
		case .pill: return NSSize(width: 36, height: 16)
		case .ring: return NSSize(width: 20, height: 20)
		default: return NSSize(width: 18, height: 18)
		}
	}

	private var label: String {
		guard let percent else { return "–" }
		return style == .pill ? Format.percent(percent) : String(percent)
	}

	private var labelSize: CGFloat {
		let isLong = (percent ?? 0) >= 100
		switch style {
		case .pill: return 10.5
		case .ring: return isLong ? 7 : 9
		default: return isLong ? 8.5 : 11
		}
	}

	func image() -> NSImage {
		let icon = self
		return NSImage(size: size, flipped: false) { rect in
			icon.draw(in: rect)
			return true
		}
	}

	private func draw(in rect: NSRect) {
		let colors = palette
		let level = CGFloat(max(0, min(100, percent ?? 0))) / 100

		if style == .ring {
			drawRing(in: rect, level: level, track: NSColor(hex: colors.track), fill: NSColor(hex: colors.fill))
		} else {
			var filled = rect
			if style == .gauge { filled.size.height *= level }
			if style == .pill { filled.size.width *= level }

			NSGraphicsContext.saveGraphicsState()
			NSBezierPath(roundedRect: rect, xRadius: 4, yRadius: 4).addClip()
			NSColor(hex: colors.track).setFill()
			rect.fill(using: .sourceOver)
			NSColor(hex: colors.fill).setFill()
			filled.fill(using: .sourceOver)
			if hasCorner {
				let corner = NSBezierPath()
				corner.move(to: NSPoint(x: rect.maxX - 6, y: rect.maxY))
				corner.line(to: NSPoint(x: rect.maxX, y: rect.maxY))
				corner.line(to: NSPoint(x: rect.maxX, y: rect.maxY - 6))
				corner.close()
				NSColor(hex: 0xF06E0C).setFill()
				corner.fill()
			}
			NSGraphicsContext.restoreGraphicsState()
		}

		let font = NSFont.monospacedDigitSystemFont(ofSize: labelSize, weight: .bold)
		let text = NSAttributedString(
			string: label,
			attributes: [.font: font, .foregroundColor: NSColor(hex: colors.ink)]
		)
		// Centré sur la hauteur des chiffres. Sans `usesLineFragmentOrigin`, l'origine est la ligne de base :
		// `draw(at:)` ajoute l'arrondi de l'interligne, et le chiffre monte d'un demi-point.
		text.draw(with: NSRect(
			x: rect.midX - text.size().width / 2,
			y: rect.midY - font.capHeight / 2,
			width: 0,
			height: 0
		), options: [])
	}

	private func drawRing(in rect: NSRect, level: CGFloat, track: NSColor, fill: NSColor) {
		let width: CGFloat = 2.4
		let circle = rect.insetBy(dx: width / 2, dy: width / 2)
		let whole = NSBezierPath(ovalIn: circle)
		whole.lineWidth = width
		(level >= 1 ? fill : track).setStroke()
		whole.stroke()
		guard level > 0, level < 1 else { return }

		// Depuis midi, dans le sens des aiguilles d'une montre.
		let arc = NSBezierPath()
		arc.appendArc(
			withCenter: NSPoint(x: circle.midX, y: circle.midY),
			radius: circle.width / 2,
			startAngle: 90,
			endAngle: 90 - 360 * level,
			clockwise: true
		)
		arc.lineWidth = width
		fill.setStroke()
		arc.stroke()
	}
}

extension NSColor {
	convenience init(hex: Int) {
		self.init(
			srgbRed: CGFloat(hex >> 16 & 0xFF) / 255,
			green: CGFloat(hex >> 8 & 0xFF) / 255,
			blue: CGFloat(hex & 0xFF) / 255,
			alpha: 1
		)
	}
}
