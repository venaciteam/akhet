import AppKit

/// Tout ce que montre la barre de menu : une fenêtre, ou deux.
struct BarContent: Equatable {
	struct Segment: Equatable {
		/// « 5h » ou « 7j », seulement quand les deux sont montrées.
		var prefix: String?
		var icon: BarIcon
		/// Temps restant, s'il est connu et demandé.
		var countdown: String?
	}

	var segments: [Segment]

	/// La taille est celle que macOS emploie lui-même dans la barre — la coder
	/// en dur donnait un texte perceptiblement plus gros que l'horloge. On
	/// garde en revanche les chiffres à chasse fixe : sans eux, la largeur de
	/// l'élément sautille à chaque minute qui s'égrène.
	private static var font: NSFont {
		.monospacedDigitSystemFont(ofSize: NSFont.menuBarFont(ofSize: 0).pointSize, weight: .regular)
	}

	var title: NSAttributedString {
		let font = Self.font
		let result = NSMutableAttributedString()
		for (index, segment) in segments.enumerated() {
			let icon = segment.icon
			let plain = icon.isStale ? NSColor.secondaryLabelColor : .labelColor
			func add(_ text: String, _ color: NSColor? = nil) {
				result.append(NSAttributedString(string: text, attributes: [.foregroundColor: color ?? plain]))
			}

			func add(_ image: NSImage, y: CGFloat) {
				let attachment = NSTextAttachment()
				attachment.image = image
				attachment.bounds = NSRect(origin: NSPoint(x: 0, y: y), size: image.size)
				result.append(NSAttributedString(attachment: attachment))
			}

			if index > 0 { add(" · ") }
			if let prefix = segment.prefix { add("\(prefix) ") }

			guard icon.style == .text else {
				let image = icon.image()
				add(image, y: (font.capHeight - image.size.height) / 2)
				if let countdown = segment.countdown { add(" \(countdown)") }
				continue
			}

			guard let percent = icon.percent else {
				add("Akhet —")
				continue
			}
			// À deux fenêtres, le séparateur se resserre pour tenir dans la barre.
			if let countdown = segment.countdown { add(countdown + (segment.prefix == nil ? " | " : "|")) }
			add(Format.percent(percent), icon.textColor)
			if icon.isWarning {
				let dot = BarIcon.dotImage()
				// À hauteur du haut des chiffres, comme sur les icônes.
				add(dot, y: font.capHeight - dot.size.height + 1)
			}
		}
		result.addAttribute(.font, value: font, range: NSRange(location: 0, length: result.length))
		return result
	}

	/// Le même contenu pour VoiceOver, qui ne lit pas un dessin.
	var spoken: String {
		let parts = segments.map { segment -> String in
			let percent = segment.icon.percent.map(Format.percent) ?? "en attente"
			let warning = segment.icon.isWarning ? "limite prévue avant la remise à zéro" : nil
			return [segment.prefix, percent, segment.countdown, warning].compactMap { $0 }.joined(separator: ", ")
		}
		return "Akhet : " + parts.joined(separator: " ; ")
	}
}

/// Planche de tous les styles (`--apercu`), pour les regarder hors de la barre.
enum BarPreview {
	static func write(to url: URL) throws {
		var rows: [(isDark: Bool, titles: [BarContent])] = []
		for isDark in [true, false] {
			for style in BarStyle.allCases {
				func content(_ tint: BarTint, _ percent: Int?, stale: Bool = false, warning: Bool = false) -> BarContent {
					let icon = BarIcon(
						style: style, tint: tint, percent: percent, isStale: stale, isWarning: warning, isDarkBar: isDark
					)
					return BarContent(segments: [.init(prefix: nil, icon: icon, countdown: percent == nil ? nil : "1j2h")])
				}
				var both = content(.plum, 46)
				both.segments[0].prefix = "5h"
				both.segments.append(.init(prefix: "7j", icon: content(.plum, 72, warning: true).segments[0].icon, countdown: "2j4h"))
				rows.append((isDark, [
					content(.neutral, 46), content(.neutral, 72), content(.neutral, 92), content(.neutral, 46, warning: true),
					content(.plum, 7), content(.plum, 46), content(.plum, 72), content(.plum, 92), content(.plum, 100),
					content(.plum, 46, warning: true), content(.plum, 72, warning: true), content(.plum, 92, warning: true),
					content(.blue, 46), content(.green, 46), content(.plum, 46, stale: true), content(.plum, nil, stale: true),
					both,
				]))
			}
		}

		let cell = NSSize(width: 104, height: 26)
		let columns = CGFloat(rows[0].titles.count + 1)
		let size = NSSize(width: cell.width * columns, height: cell.height * CGFloat(rows.count))
		guard let bitmap = NSBitmapImageRep(
			bitmapDataPlanes: nil, pixelsWide: Int(size.width) * 2, pixelsHigh: Int(size.height) * 2,
			bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
			colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0
		), let context = { bitmap.size = size; return NSGraphicsContext(bitmapImageRep: bitmap) }() else {
			throw Shell.Failure(message: "image impossible à créer")
		}
		NSGraphicsContext.saveGraphicsState()
		NSGraphicsContext.current = context
		for (index, row) in rows.enumerated() {
			let y = size.height - cell.height * CGFloat(index + 1)
			NSAppearance(named: row.isDark ? .darkAqua : .aqua)?.performAsCurrentDrawingAppearance {
				NSColor(hex: row.isDark ? 0x2A2A2C : 0xE9E9EC).setFill()
				NSRect(x: 0, y: y, width: size.width, height: cell.height).fill()
				for (column, content) in row.titles.enumerated() {
					let title = content.title
					title.draw(at: NSPoint(x: CGFloat(column) * cell.width + 8, y: y + (cell.height - title.size().height) / 2))
				}
			}
		}
		NSGraphicsContext.restoreGraphicsState()
		guard let png = bitmap.representation(using: .png, properties: [:]) else {
			throw Shell.Failure(message: "image impossible à écrire")
		}
		try png.write(to: url)
	}
}
