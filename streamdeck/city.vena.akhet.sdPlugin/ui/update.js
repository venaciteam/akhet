/**
 * Version installée et recherche d'une nouvelle, communes aux panneaux des deux
 * touches. S'appuie sur `translate`, défini par chaque page.
 */
(() => {
	const client = SDPIComponents.streamDeckClient;
	const text = document.getElementById("update-state");
	const button = document.getElementById("update-button");
	let action = "check";

	client.sendToPropertyInspector.subscribe((message) => {
		const value = message?.payload ?? message;
		if (value?.kind !== "update") return;

		text.textContent = translate(`pi.update.${value.status}`)
			.replace("{version}", value.version)
			.replace("{latest}", value.latest);
		action = value.status === "available" ? "download" : "check";
		button.textContent = translate(`pi.update.${action}`);
		button.disabled = value.status === "working";
		document.getElementById("update").hidden = false;
	});

	button.addEventListener("click", () => {
		client.send("sendToPlugin", { updateAction: action }).catch(() => {});
	});
})();
