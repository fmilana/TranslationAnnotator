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

  document.addEventListener('click', event => {
    if (!event.target.closest('#explanationPopup, [data-index]')) closeExplanationPopup();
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
        setupCellEventListeners(target, source, chunk);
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

// A fragment can belong to several proposals. Indices are local to a row.
let clearSelection = null;

function setupCellEventListeners(target, source, chunk) {
  const members = new Map();
  const recovered = new Set(chunk.recovered || []);
  for (const cell of [source, target]) {
    for (const part of cell.querySelectorAll('[data-index]')) {
      const ids = part.dataset.index.split(' ').map(Number);
      for (const id of ids) {
        if (!members.has(id)) members.set(id, []);
        members.get(id).push(part);
      }
      const label = ids.length > 1
        ? `${ids.length} overlapping annotations. Click to browse explanations.`
        : chunk.explanations[ids[0]] || 'Explanation unavailable';
      part.title = label;
      part.tabIndex = 0;
      part.setAttribute('role', 'button');
      part.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          part.click();
        }
      });
      part.addEventListener('mouseenter', () => {
        if (!clearSelection) mark(ids, true);
      });
      part.addEventListener('mouseleave', () => {
        if (!clearSelection) mark(ids, false);
      });
      part.addEventListener('click', () => {
        closeExplanationPopup();
        mark(ids, false);
        openExplanation(ids, chunk.explanations, recovered, mark);
      });
    }
  }

  function mark(ids, active) {
    for (const id of ids) {
      for (const part of members.get(id)) {
        part.classList.toggle('linked', active);
        if (source.contains(part)) {
          part.classList.toggle('semi-highlight-text', !active);
          part.classList.toggle('highlight-text', active);
        }
      }
    }
  }
}

function openExplanation(ids, explanations, recovered, mark) {
  const popup = document.createElement('aside');
  popup.id = 'explanationPopup';
  popup.classList.toggle('dark-mode', document.body.classList.contains('bg-dark'));
  popup.setAttribute('aria-label', 'Annotation explanation');
  popup.innerHTML = `
    <button class="close-button" aria-label="Close explanation"></button>
    <h3 class="explanation-title">Explanation</h3>
    <div class="explanation-nav">
      <button class="previous" aria-label="Previous explanation">Previous</button>
      <span aria-live="polite"></span>
      <button class="next" aria-label="Next explanation">Next</button>
    </div>
    <div class="explanation-content" aria-live="polite"></div>`;
  const nav = popup.querySelector('.explanation-nav');
  nav.hidden = ids.length === 1;
  let position = 0;
  function select(next) {
    if (clearSelection) clearSelection();
    position = (next + ids.length) % ids.length;
    const id = ids[position];
    mark([id], true);
    clearSelection = () => mark([id], false);
    popup.dataset.index = id;
    popup.querySelector('h3').textContent = recovered.has(id) ? 'Recovered annotation' : 'Explanation';
    nav.querySelector('span').textContent = `${position + 1} of ${ids.length}`;
    popup.querySelector('.explanation-content').textContent = explanations[id] || 'Explanation unavailable';
    popup.scrollTop = 0;
  }
  popup.querySelector('.close-button').onclick = closeExplanationPopup;
  popup.querySelector('.previous').onclick = () => select(position - 1);
  popup.querySelector('.next').onclick = () => select(position + 1);
  select(0);
  popup.style.display = 'block';
  document.body.appendChild(popup);
}

function closeExplanationPopup() {
  document.getElementById('explanationPopup')?.remove();
  if (clearSelection) clearSelection();
  clearSelection = null;
}

document.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeExplanationPopup();
});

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
        <p><strong>Click on highlighted text</strong> in either the Source Text (left column) or the Target Text with AI-generated annotations (right column) to see explanations. Double underlines mark overlapping annotations. Use Previous and Next to read each one.</p>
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
