// The example site's script. The Autonomi extension runs a website's scripts
// only where the site has an address of its own (its "Website scripts"
// setting); shown as a static page inside the extension, this file is never
// loaded and the page keeps its "scripts are turned off" notice.

const VISITS_KEY = "visits";

const panel = document.querySelector(".script-demo");
const fact = document.getElementById("script-fact");

document.getElementById("script-off").hidden = true;
document.getElementById("script-on").hidden = false;
document.getElementById("script-state").textContent = "Running";
panel.dataset.scripts = "on";

document.getElementById("script-address").textContent = location.host;

// Storage belongs to the site's address, so no other site can read this count.
const visits = Number(localStorage.getItem(VISITS_KEY) ?? 0) + 1;
localStorage.setItem(VISITS_KEY, String(visits));
document.getElementById("script-visits").textContent = String(visits);

// Another file of this site, fetched by path like any file on a web server.
const facts = await fetch(new URL("facts.json", import.meta.url)).then(
  (response) => response.json(),
  () => [],
);
let shown = 0;
const showFact = () => {
  fact.textContent = facts.length > 0 ? facts[shown % facts.length] : "Could not read the file.";
  shown += 1;
};
showFact();
document.getElementById("script-next").addEventListener("click", showFact);
