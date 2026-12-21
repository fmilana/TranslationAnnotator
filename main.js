const translators = ["behn", "knight", "glanvill"];

const tags = {
    "IIM": "Indirect Manipulation",
    "LS": "Language Simplification",
    "NCE": "Domestication",
    "RW": "Explicitation",
    "SC": "Self-Censorship",
    "UP": "Added Text"
}

let firstLoad = true;

document.addEventListener("DOMContentLoaded", function () {
  showLoading();

  let translator = "knight";
  let tag = "IIM";
  let model = "gpt";

  // Get the navbar and content wrapper elements
  const navbar = document.querySelector(".navbar");
  const contentWrapper = document.querySelector(".content-wrapper");

  document.querySelectorAll(".translator-item").forEach(item => {
    item.addEventListener("click", function(e) {
      e.preventDefault();
      const translatorSelected = this.textContent.replace(/\s*\(\d+\)$/, '').toLowerCase();

      // Update the displayed translator in the dropdown
      document.getElementById("selectedTranslator").textContent = this.textContent;

      // Store the selected translator in the variable
      let same = false;
      if (translatorSelected === translator.toLowerCase()) {
        same = true;
      }

      if (same) {
        return;
      }

      translator = translatorSelected;

      // load data for the selected translator
      showLoading();

      closeExplanationPopup();

      // setTimeout(() => {
        loadData();
      // }, 0);

      // Prevent default anchor behavior
      e.preventDefault();
    });
  });

  document.querySelectorAll(".tag-item").forEach(item => {
    item.addEventListener("click", function(e) {
      e.preventDefault();
      const tagSelected = this.textContent.split(" -")[0];

      // Update the displayed tag in the dropdown
      document.getElementById("selectedTag").textContent = tagSelected;

      let same = false;
      if (tagSelected === tag) {
        same = true;
      }
      if (same) {
        return;
      }

      // Store the selected tag in the variable
      tag = tagSelected;

      showLoading();

      closeExplanationPopup();

      // load data for the selected tag
      // setTimeout(() => {
        loadData();
      // }, 0);

      // Prevent default anchor behavior
      e.preventDefault();
    });
  });

  document.querySelectorAll(".model-item").forEach(item => {
    item.addEventListener("click", function(e) {
      e.preventDefault();
      const fullModelName = this.textContent;
      const modelSelected = fullModelName.split("-")[0].toLowerCase();

      if (modelSelected === model) {
        return;
      }

      document.getElementById("selectedModel").textContent = fullModelName;

      model = modelSelected;

      showLoading();

      closeExplanationPopup();

      loadData();

      e.preventDefault();
    });
  });

  const save = document.getElementById('saveButton');
  save.addEventListener('click', async () => {
    save.disabled = true;
    try {
      if (window.electron) await window.electron.saveFiles();
      else await saveFilesToZip();
    } catch (error) {
      alert('Export failed. Try an empty destination. ' + error.message);
    } finally {
      save.disabled = false;
    }
  });

  // dark mode toggle
  const toggle = document.getElementById("darkModeToggle");

  // set light mode by default

  toggle.checked = false;

  // Set initial icon based on toggle state
  updateTheme(toggle.checked);

  // Add event listener to toggle
  toggle.addEventListener("change", function() {

      updateTheme(this.checked);
  });

  // Listen for scroll events on the content wrapper instead of window
  contentWrapper.addEventListener("scroll", function() {
      if (contentWrapper.scrollTop > 0) {
      // User has scrolled down, add shadow
      navbar.classList.add("navbar-shadow");
      } else {
      // User is at the top, remove shadow
      navbar.classList.remove("navbar-shadow");
      }
  });

  // Initial check in case page is loaded scrolled down
  if (contentWrapper.scrollTop > 0) {
      navbar.classList.add("navbar-shadow");
  }

  // Close popup when clicking outside of it
  document.addEventListener('click', function(event) {
      const popup = document.getElementById('explanationPopup');

      // Check if the popup exists and is visible
      if (popup && popup.style.display === 'block') {
          // Check if the click was inside the popup or on the close button
          if (popup.contains(event.target) || event.target.classList.contains('close-button')) {
              return; // Don't close if clicking on popup or close button
          }

          // Check if click is on a highlighted text element
          let targetElement = event.target;
          let isHighlightedText = false;

          // Check if the click is on or inside a highlighted text
          while (targetElement && !isHighlightedText) {
              if (targetElement.classList && targetElement.classList.contains('highlight-text-container')) {
                  isHighlightedText = true;
              }
              targetElement = targetElement.parentElement;
          }

          // If click was on a highlighted text, don't close the popup
          if (isHighlightedText) {
              return;
          }

          // For all other cases, close the popup
          closeExplanationPopup();
      }
  });

  let request = 0;
  loadData();

  async function loadData() {
    const id = ++request;
    const table = document.getElementById('comparisonTableBody');
    const manual = document.getElementById('manualCount');
    const ai = document.getElementById('aiCount');
    try {
      const data = window.electron
        ? await window.electron.readData(translator, tag, model)
        : await (await fetchFile(`data/${model}/${translator}_${tag}.json`)).json();
      if (request !== id) return;
      table.replaceChildren();
      for (const chunk of data.chunks) {
        const row = table.insertRow();
        const source = row.insertCell();
        source.innerHTML = chunk.sourceHtml;
        row.insertCell().innerHTML = chunk.manualHtml;
        const target = row.insertCell();
        target.innerHTML = chunk.aiHtml;
        setupCellEventListeners(target, source, chunk.explanations);
      }
      manual.textContent = `${data.counts.manual} occurrences of ${tags[tag]}`;
      ai.textContent = `${data.counts.ai} highlighted of ${data.counts.proposed} proposed`;
      if (firstLoad && !window.electron) createWelcomePopup();
      firstLoad = false;
    } catch (error) {
      if (request !== id) return;
      table.replaceChildren();
      const cell = table.insertRow().insertCell();
      cell.colSpan = 3;
      cell.textContent = 'Could not load comparison. ' + error.message;
      manual.textContent = ai.textContent = 'Unavailable';
    } finally {
      if (request === id) hideLoading();
    }
  }
});

// ui handler functions
// Module-level state for tracking highlighted elements
let currentHighlightedSource = null;
let popupOpen = false;


function setupCellEventListeners(aiCell, sourceCell, explanations) {
  if (!aiCell || !sourceCell || !explanations) {
      console.error("Missing required parameters for setupCellEventListeners");
      return;
  }

  // Source cell mouseover event
  sourceCell.addEventListener("mouseover", function(event) {
      const container = event.target.closest(".highlight-text-container");
      if (!container) return;

      const highlightText = container.querySelector(".semi-highlight-text");
      if (highlightText) {
          // Allow highlighting on hover even when popup is open, but
          // don't change the current highlighted source when popup is open
          highlightText.classList.remove("semi-highlight-text");
          highlightText.classList.add("highlight-text");
      }
  });

  // Source cell mouseout event
  sourceCell.addEventListener("mouseout", function(event) {
      const container = event.target.closest(".highlight-text-container");
      if (!container) return;

      const highlightText = container.querySelector(".highlight-text");
      // Allow un-highlighting on mouseout even when popup is open,
      // but don't change the current highlighted source
      if (highlightText && highlightText !== currentHighlightedSource) {
          highlightText.classList.remove("highlight-text");
          highlightText.classList.add("semi-highlight-text");
      }
  });

  // Source cell click event
  sourceCell.addEventListener("click", function(event) {
      const container = event.target.closest(".highlight-text-container");
      if (!container) return;

      const highlightText = container.querySelector(".highlight-text") ||
                            container.querySelector(".semi-highlight-text");

      if (!highlightText) return;

      const index = parseInt(highlightText.getAttribute("data-index"));
      if (isNaN(index) || !explanations[index]) return;

      // If we already have a highlighted source that's different, unhighlight it first
      if (currentHighlightedSource && currentHighlightedSource !== highlightText) {
          currentHighlightedSource.classList.remove("highlight-text");
          currentHighlightedSource.classList.add("semi-highlight-text");
      }

      // Show explanation popup
      showExplanationPopup(explanations[index]);
      popupOpen = true; // Set popup state to open

      // Update current highlighted source
      currentHighlightedSource = highlightText;

      // Ensure proper highlighting
      highlightText.classList.remove("semi-highlight-text");
      highlightText.classList.add("highlight-text");
  });

  // AI cell click event
  aiCell.addEventListener("click", function(event) {
      const container = event.target.closest(".highlight-text-container");
      if (!container) return;

      const highlightText = container.querySelector(".highlight-text");
      if (!highlightText) return;

      const index = parseInt(highlightText.getAttribute("data-index"));
      if (isNaN(index) || !explanations[index]) return;

      // If we already have a highlighted source, unhighlight it first
      if (currentHighlightedSource) {
          currentHighlightedSource.classList.remove("highlight-text");
          currentHighlightedSource.classList.add("semi-highlight-text");
      }

      // Show explanation popup
      showExplanationPopup(explanations[index]);
      popupOpen = true; // Set popup state to open

      // Highlight corresponding source text
      const sourceHighlight = sourceCell.querySelector(`[data-index="${index}"]`);
      if (sourceHighlight) {
          sourceHighlight.classList.remove("semi-highlight-text");
          sourceHighlight.classList.add("highlight-text");
          currentHighlightedSource = sourceHighlight;
      }
  });

  // AI cell mouseover event
  aiCell.addEventListener("mouseover", function(event) {
      // Allow highlighting on hover even when popup is open
      const container = event.target.closest(".highlight-text-container");
      if (!container) return;

      const highlightText = container.querySelector(".highlight-text");
      if (!highlightText) return;

      const index = parseInt(highlightText.getAttribute("data-index"));
      if (isNaN(index) || !explanations[index]) return;

      // Show tooltip
      highlightText.setAttribute("title", explanations[index]);

      // Highlight source
      const sourceHighlight = sourceCell.querySelector(`[data-index="${index}"]`);
      if (sourceHighlight && sourceHighlight !== currentHighlightedSource) {
          sourceHighlight.classList.remove("semi-highlight-text");
          sourceHighlight.classList.add("highlight-text");
      }
  });

  // AI cell mouseout event
  aiCell.addEventListener("mouseout", function(event) {
      const container = event.target.closest(".highlight-text-container");
      if (!container) return;

      const highlightText = container.querySelector(".highlight-text");
      if (!highlightText) return;

      const index = parseInt(highlightText.getAttribute("data-index"));
      if (isNaN(index)) return;

      // Reset source highlighting
      const sourceHighlight = sourceCell.querySelector(`[data-index="${index}"]`);
      if (sourceHighlight && sourceHighlight !== currentHighlightedSource) {
          sourceHighlight.classList.remove("highlight-text");
          sourceHighlight.classList.add("semi-highlight-text");
      }
  });
}


function showExplanationPopup(explanation) {
  // Create popup element if it doesn't exist
  let popup = document.getElementById("explanationPopup");
  if (!popup) {
      popup = document.createElement("div");
      popup.id = "explanationPopup";

      const isDarkMode = document.body.classList.contains("bg-dark");
      if (isDarkMode) {
          popup.className = "dark-mode";
      }

      // Add close button
      const closeButton = document.createElement("button");
      closeButton.className = "close-button";
      closeButton.onclick = function() {
          closeExplanationPopup();
      };
      popup.appendChild(closeButton);
      document.body.appendChild(popup);
      popupOpen = true;
  }

  // Get the width of the third column
  const thirdColumn = document.querySelector("#comparisonTableBody tr td:nth-child(3)");
  if (thirdColumn) {
      const columnWidth = thirdColumn.offsetWidth;
      popup.style.width = columnWidth + "px";
      popup.style.maxWidth = columnWidth + "px";
  }

  // Clear previous content
  while (popup.childNodes.length > 1) {
      popup.removeChild(popup.lastChild);
  }

  // Create title element
  const titleElement = document.createElement("h3");
  titleElement.textContent = "Explanation";
  titleElement.className = "explanation-title";
  popup.appendChild(titleElement);

  // Create content div with the explanation
  const contentDiv = document.createElement("div");
  contentDiv.textContent = explanation;
  contentDiv.className = "explanation-content";
  popup.appendChild(contentDiv);

  // Show popup
  popup.style.display = "block";
}


function closeExplanationPopup() {
  const popup = document.getElementById("explanationPopup");
  if (popup) {
      popup.style.display = "none";
      if (currentHighlightedSource) {
          currentHighlightedSource.classList.remove("highlight-text");
          currentHighlightedSource.classList.add("semi-highlight-text");
          currentHighlightedSource = null;  // Clear the highlighted source
          popupOpen = false;
      }
  }
}


function updateTheme(isDarkMode) {
  const themeIcon = document.getElementById("themeIcon");

  if (isDarkMode) {
      // Dark mode is on - show moon icon
      themeIcon.className = "bi bi-moon-stars-fill";

      // Set dark mode styles
      document.body.classList.add("bg-dark");
      document.getElementById("comparisonTable").classList.add("table-dark");
      document.getElementById("fontenelleLabel").classList.add("dark-mode");
      document.getElementById("aiCount").classList.add("dark-mode");
      document.getElementById("manualCount").classList.add("dark-mode");
      if (document.getElementById("explanationPopup")) {
          document.getElementById("explanationPopup").className = "dark-mode";
      }
  } else {
      // Dark mode is off - show sun icon
      themeIcon.className = "bi bi-sun-fill";

      // Remove dark mode styles
      document.body.classList.remove("bg-dark");
      document.getElementById("comparisonTable").classList.remove("table-dark");
      document.getElementById("fontenelleLabel").classList.remove("dark-mode");
      document.getElementById("aiCount").classList.remove("dark-mode");
      document.getElementById("manualCount").classList.remove("dark-mode");
      if (document.getElementById("explanationPopup")) {
          document.getElementById("explanationPopup").classList.remove("dark-mode");
      }
  }
}


function showLoading() {
  document.getElementById('loadingScreen').classList.add('active');
}


function hideLoading() {
  document.getElementById('loadingScreen').classList.remove('active');
}


function getCurrentHighlight() {
  return currentHighlightedSource;
}


function setCurrentHighlight(element) {
  currentHighlightedSource = element;
}


async function fetchFile(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path} returned ${response.status}`);
  return response;
}

async function saveFilesToZip() {
  const zip = new JSZip();
  const names = ['fontenelle', ...translators.flatMap(t => Object.keys(tags).map(tag => t + '_' + tag))];
  const files = [];
  for (const model of ['claude', 'gpt', 'gemini']) {
    for (const ext of ['xml', 'txt']) {
      for (const name of names) files.push(`${model}/${ext}/${name}.${ext}`);
    }
  }
  await Promise.all(files.map(async file => {
    const response = await fetchFile('data/extracted/' + file);
    zip.file(file, await response.arrayBuffer());
  }));
  const link = document.createElement('a');
  link.href = URL.createObjectURL(await zip.generateAsync({type: 'blob'}));
  link.download = 'translation_annotator_results.zip';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

function createWelcomePopup() {
  // Check if user has seen the popup before
  if (sessionStorage.getItem('welcomePopupShown') === 'true') {
    return; // Skip if already shown in this session
  }

  // Create modal backdrop
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';

  // Create popup container
  const popup = document.createElement('div');
  popup.id = 'welcomePopup';
  popup.className = document.body.classList.contains('bg-dark') ? 'welcome-popup dark-mode' : 'welcome-popup';

  // Create title
  const title = document.createElement('h3');
  title.textContent = 'Welcome to the Translation Annotator';
  title.className = 'welcome-title';

  // Create content
  const content = document.createElement('div');
  content.className = 'welcome-content';
  content.innerHTML = `
    <p>This tool helps you display and compare manual and AI-generated annotations on different English translations of "Conversations on the Plurality of Worlds" by Bernard Le Bovier de Fontenelle, 1686.</p>
    <div class="instruction-container">
      <div class="instruction-item">
        <i class="bi bi-hand-index"></i>
        <p><strong>Click on highlighted text</strong> in either the Source Text (left column) or the Target Text with AI-generated annotations (right column) to see explanations.</p>
      </div>
      <div class="instruction-item">
        <i class="bi bi-arrow-left-right"></i>
        <p>Hover over AI-generated annotations in the right column to see the corresponding text highlighted in the Source Text.</p>
      </div>
      <div class="instruction-item">
        <i class="bi bi-list"></i>
        <p>Use the <strong>Translator</strong>, <strong>Tag</strong> and <strong>Model</strong> dropdowns in the top left corner to switch between different translations and annotation types.</p>
      </div>
    </div>
  `;

  // Create button container
  const buttonContainer = document.createElement('div');
  buttonContainer.className = 'welcome-button-container';

  // Create close button
  const closeButton = document.createElement('button');
  closeButton.className = 'btn btn-primary';
  closeButton.textContent = 'Got it!';
  closeButton.onclick = function() {
    // Hide and remove popup
    document.body.removeChild(backdrop);
    document.body.removeChild(popup);

    // Set flag in sessionStorage instead of localStorage
    sessionStorage.setItem('welcomePopupShown', 'true');
  };

  // Assemble popup
  buttonContainer.appendChild(closeButton);
  popup.appendChild(title);
  popup.appendChild(content);
  popup.appendChild(buttonContainer);

  // Add to body
  document.body.appendChild(backdrop);
  document.body.appendChild(popup);
}
