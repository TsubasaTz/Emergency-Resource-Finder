// Set the localStorage key and the max wait time for a server request.
const cacheKey = "community-resource-finder:saved-centers";
const requestTimeout = 5000;

// Find the page elements that JavaScript reads or updates.
const elements = {
  clearButton: document.querySelector("#clear-cache"),
  message: document.querySelector("#message"),
  centerList: document.querySelector("#center-list"),
  centerItems: document.querySelector("#center-items"),
  details: document.querySelector("#resource"),
  backButton: document.querySelector("#back-to-centers"),
  name: document.querySelector("#resource-name"),
  address: document.querySelector("#resource-address"),
  access: document.querySelector("#resource-access"),
  status: document.querySelector("#resource-status"),
  updated: document.querySelector("#resource-updated")
};

// Display status timestamps in Los Angeles local time.
const dateFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles",
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short"
});

// Tracks display centers and if they came from the localStorage.
let centers = [];
let usingSavedCenters = false;

// Identify the latest load and have a way to cancel it.
let loadVersion = 0;
let activeController = null;

// Shows a message on the page's status area, optionally a warning or success.
function showMessage(text, isWarning = false, isSuccess = false) {
  elements.message.toggleAttribute("data-warning", isWarning);
  elements.message.toggleAttribute("data-success", isSuccess);
  elements.message.textContent = text;
}

// Check that the center has the right fields and a status timestamp.
function isValidResource(resource) {
  return Boolean(
    resource &&
    typeof resource.id === "string" &&
    resource.id.length > 0 &&
    typeof resource.name === "string" &&
    typeof resource.address === "string" &&
    typeof resource.wheelchairAccess === "string" &&
    typeof resource.status === "string" &&
    typeof resource.statusUpdatedAt === "string" &&
    !Number.isNaN(Date.parse(resource.statusUpdatedAt))
  );
}

// Checks that the data is an array of valid centers. Each valid center has a unique ID.
function isValidResourceList(resources) {
  return Array.isArray(resources) &&
    resources.every(isValidResource) &&
    new Set(resources.map((resource) => resource.id)).size === resources.length;
}

// Read and validate saved centers. Return empty list if none are saved.
function readSavedCenters() {
  const savedCenters = localStorage.getItem(cacheKey);
  if (!savedCenters) {
    return [];
  }

  const parsedCenters = JSON.parse(savedCenters);
  if (!isValidResourceList(parsedCenters)) {
    throw new Error("Saved cooling center data is invalid.");
  }

  return parsedCenters;
}

// One button for each center and switches the page back to the list view.
function renderCenterList() {
  elements.centerItems.replaceChildren();

  centers.forEach((center) => {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.className = "secondary resource-choice";
    button.type = "button";
    button.textContent = center.name;
    button.addEventListener("click", () => selectCenter(center));
    item.append(button);
    elements.centerItems.append(item);
  });

  elements.centerList.hidden = false;
  elements.details.hidden = true;
}

// Fill in the selected center's details and switch to the detail view.
function showDetails(center) {
  elements.name.textContent = center.name;
  elements.address.textContent = center.address;
  elements.access.textContent = center.wheelchairAccess;
  elements.status.textContent = center.status;
  elements.updated.dateTime = center.statusUpdatedAt;
  elements.updated.textContent = dateFormat.format(new Date(center.statusUpdatedAt));
  elements.centerList.hidden = true;
  elements.details.hidden = false;
}

// Save a center when it is selected from the list.
function selectCenter(center) {
  if (!usingSavedCenters) {
    try {
      const savedCenters = readSavedCenters();

      // Replace any previous copy of this center so it appears once.
      const updatedCenters = savedCenters.filter(
        (savedCenter) => savedCenter.id !== center.id
      );
      updatedCenters.push(center);
      localStorage.setItem(cacheKey, JSON.stringify(updatedCenters));
      showMessage("Cooling center details saved on this device.");
    } catch {
      showMessage(
        "Showing the cooling center, but the browser could not save it for offline use.",
        true
      );
    }
  }

  // Shows center details
  showDetails(center);
}

// Switch to the saved list when the browser is offline or the live data is unavailable.
function showSavedCenters(reason = "You are offline.") {
  usingSavedCenters = true;

  try {
    centers = readSavedCenters();
    renderCenterList();

    if (centers.length === 0) {
      showMessage(
        `${reason} No cooling centers have been saved on this device yet.`,
        true
      );
      return;
    }

    showMessage(
      `${reason} Showing only cooling centers previously selected on this device.`,
      true
    );
  } catch {
    // Empty list is show with a warning. 
    centers = [];
    renderCenterList();
    showMessage(`${reason} The saved cooling centers could not be read.`, true);
  }
}

// Load the latest list from the server or fall back to saved centers.
async function loadCenters(isReconnect = false) {
  // Mark this as the newest load and cancel any previous request.
  const version = ++loadVersion;
  if (activeController) {
    activeController.abort();
  }

  // Use the saved list immediately when the browser reports it is offline.
  if (navigator.onLine === false) {
    showSavedCenters();
    return;
  }

  // Cancel the request if it takes longer than five seconds.
  const controller = new AbortController();
  activeController = controller;
  const timeoutId = window.setTimeout(
    () => controller.abort(),
    requestTimeout
  );

  try {
    // Bypass the browser's HTTP cache when requesting the live list.
    const response = await fetch("./resource.json", {
      cache: "no-store",
      signal: controller.signal
    });

    // Ignore a response if a newer load or offline event has taken over.
    if (version !== loadVersion) {
      return;
    }

    if (!response.ok) {
      showSavedCenters(`The cooling center request failed (HTTP ${response.status}).`);
      return;
    }

    // Read the JSON and show a specific warning if the response cannot be parsed.
    let resources;
    try {
      resources = await response.json();
    } catch {
      if (version === loadVersion) {
        showSavedCenters("The server returned invalid JSON.");
      }
      return;
    }

    // Check again because reading the response body takes time.
    if (version !== loadVersion) {
      return;
    }

    // Confirm the parsed JSON has the expected cooling-center fields and IDs.
    if (!isValidResourceList(resources)) {
      showSavedCenters("The server returned invalid cooling center data.");
      return;
    }

    // Display the validated list from the server.
    centers = resources;
    usingSavedCenters = false;
    renderCenterList();
    if (isReconnect) {
      showMessage("You are back online. Internet connection has been restored.", false, true);
    } else {
      showMessage("Choose a cooling center to view its details.");
    }
  } catch {
    // Only the current load can switch the page to the saved list.
    if (version === loadVersion) {
      showSavedCenters("The cooling center list could not be reached.");
    }
  } finally {
    // Clear this load's timer and release its controller if it is still current.
    window.clearTimeout(timeoutId);
    if (activeController === controller) {
      activeController = null;
    }
  }
}

// Remove saved center data from this device and update the displayed list.
function clearSavedCenters() {
  try {
    localStorage.removeItem(cacheKey);

    // Empty the displayed list only if it was showing saved centers.
    if (usingSavedCenters) {
      centers = [];
      renderCenterList();
      showMessage(
        "Saved cooling centers were cleared. No centers are available offline.",
        true
      );
      return;
    }

    renderCenterList();
    showMessage("Saved cooling centers were cleared from this device.");
  } catch {
    showMessage("The browser could not clear the saved cooling centers.", true);
  }
}

// Connect the Back and Clear buttons to their actions.
elements.backButton.addEventListener("click", () => {
  renderCenterList();
});
elements.clearButton.addEventListener("click", clearSavedCenters);

// When connectivity drops, cancel the live request and switch to saved centers.
window.addEventListener("offline", () => {
  loadVersion += 1;
  if (activeController) {
    activeController.abort();
  }
  showSavedCenters();
});

// Register the service worker that lets the page itself reload offline.
async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) {
    showMessage(
      "Offline page reload requires HTTPS or localhost.",
      true
    );
    return;
  }

  try {
    await navigator.serviceWorker.register("./serviceWorker.js");
  } catch {
    showMessage(
      "Offline page support could not be enabled. Open the app over HTTPS or localhost.",
      true
    );
  }
}

// Load the centers first, then register the service worker.
async function initializeApp(isReconnect = false) {
  await loadCenters(isReconnect);
  await registerServiceWorker();
}

// Reload the list when connectivity comes back and start the app on page load.
window.addEventListener("online", () => initializeApp(true));

initializeApp();
