const MAX_EMAILS = 20;
const REQUEST_DELAY_MS = 650;
const REQUEST_TIMEOUT_MS = 12000;
const API_BASE_URL = "https://api.xposedornot.com/v1/check-email/";

const form = document.getElementById("breachForm");
const emailInput = document.getElementById("emails");
const consentInput = document.getElementById("consent");
const errorMessage = document.getElementById("input-error");
const inputCount = document.getElementById("input-count");
const submitButton = document.getElementById("submitButton");
const resultsSection = document.getElementById("resultsSection");
const progressPanel = document.getElementById("progressPanel");
const progressText = document.getElementById("progressText");
const progressTrack = document.getElementById("progressTrack");
const progressBar = document.getElementById("progressBar");
const accountResults = document.getElementById("accountResults");
const downloadButton = document.getElementById("downloadButton");

let isChecking = false;
let completedResults = [];

function getEmailAddresses(value) {
  const seen = new Set();
  return value
    .split(/[\n,;]+/)
    .map((email) => email.trim())
    .filter((email) => {
      if (!email) return false;
      const key = email.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function isValidEmail(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email);
}

function setInputError(message) {
  errorMessage.textContent = message;
  errorMessage.hidden = !message;
  emailInput.setAttribute("aria-invalid", message ? "true" : "false");
}

function updateInputCount() {
  const count = getEmailAddresses(emailInput.value).length;
  inputCount.textContent = `${count} / ${MAX_EMAILS}`;
  inputCount.classList.toggle("count-over-limit", count > MAX_EMAILS);
  if (errorMessage.hidden) emailInput.removeAttribute("aria-invalid");
}

function updateSummary() {
  const successful = completedResults.filter((result) => result.status !== "error");
  const exposed = successful.filter((result) => result.status === "exposed").length;
  const clear = successful.length - exposed;
  const clearPercentage = successful.length
    ? Math.round((clear / successful.length) * 100)
    : null;
  const errors = completedResults.length - successful.length;

  document.getElementById("checkedCount").textContent = String(successful.length);
  document.getElementById("clearRate").textContent =
    clearPercentage === null ? "—" : `${clearPercentage}%`;
  document.getElementById("exposedCount").textContent = String(exposed);
  document.getElementById("errorCount").textContent = String(errors);
}

function updateProgress(completed, total, currentEmail) {
  const percentage = total ? Math.round((completed / total) * 100) : 0;
  progressText.textContent = completed < total
    ? `cek ${currentEmail} · ${completed}/${total}`
    : `selesai · ${total} email`;
  progressTrack.setAttribute("aria-valuenow", String(percentage));
  progressBar.style.width = `${percentage}%`;
}

function createTextElement(tagName, className, text) {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  element.textContent = text;
  return element;
}

function renderResult(result) {
  const card = document.createElement("article");
  card.className = `account-card account-card-${result.status}`;

  const heading = document.createElement("div");
  heading.className = "account-card-heading";
  heading.appendChild(createTextElement("h3", "account-email", result.email));

  const statusText = result.status === "clear"
    ? "bersih"
    : result.status === "exposed"
      ? `${result.breaches.length} temuan`
      : "gagal";
  const status = createTextElement("span", `result-badge result-badge-${result.status}`, statusText);
  heading.appendChild(status);
  card.appendChild(heading);

  if (result.status === "exposed") {
    card.appendChild(createTextElement(
      "p",
      "result-description",
      "Ditemukan di:"
    ));
    const list = document.createElement("ul");
    list.className = "breach-list";
    const visibleBreaches = result.breaches.slice(0, 12);
    visibleBreaches.forEach((breach) => {
      list.appendChild(createTextElement("li", "", breach));
    });
    card.appendChild(list);

    if (result.breaches.length > visibleBreaches.length) {
      const moreBreaches = document.createElement("details");
      moreBreaches.className = "more-breaches";
      moreBreaches.appendChild(createTextElement(
        "summary",
        "",
        `Tampilkan ${result.breaches.length - visibleBreaches.length} temuan lainnya`
      ));
      const remainingList = document.createElement("ul");
      remainingList.className = "breach-list";
      result.breaches.slice(12).forEach((breach) => {
        remainingList.appendChild(createTextElement("li", "", breach));
      });
      moreBreaches.appendChild(remainingList);
      card.appendChild(moreBreaches);
    }
  } else if (result.status === "clear") {
    card.appendChild(createTextElement(
      "p",
      "result-description",
      "Tidak ada temuan."
    ));
  } else {
    card.appendChild(createTextElement("p", "result-description", result.message));
  }

  accountResults.appendChild(card);
}

async function lookupEmail(email) {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(
      `${API_BASE_URL}${encodeURIComponent(email)}?details=true`,
      {
        method: "GET",
        headers: { Accept: "application/json" },
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: controller.signal,
      }
    );

    let data;
    try {
      data = await response.json();
    } catch {
      throw new Error("Layanan mengirim respons yang tidak dapat dibaca.");
    }

    if (response.status === 404 || data?.Error === "Not found") {
      return { email, status: "clear", breaches: [] };
    }

    if (response.status === 429) {
      throw new Error("Batas layanan tercapai. Coba lagi nanti.");
    }

    if (!response.ok) {
      throw new Error(`Layanan mengembalikan kesalahan (HTTP ${response.status}).`);
    }

    if (!Array.isArray(data?.breaches)) {
      throw new Error("Format hasil dari layanan tidak sesuai.");
    }

    const breaches = [...new Set(
      data.breaches.flat(Infinity).filter((value) => typeof value === "string" && value.trim())
    )];

    return {
      email,
      status: breaches.length ? "exposed" : "clear",
      breaches,
    };
  } catch (error) {
    if (error.name === "AbortError") {
      return { email, status: "error", message: "Pemeriksaan melewati batas waktu. Coba lagi." };
    }
    return {
      email,
      status: "error",
      message: error instanceof Error ? error.message : "Pemeriksaan gagal karena kesalahan yang tidak diketahui.",
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}

async function runChecks(emails) {
  isChecking = true;
  submitButton.disabled = true;
  submitButton.querySelector(".button-label").textContent = "[ memeriksa... ]";
  progressPanel.hidden = false;
  completedResults = [];
  accountResults.replaceChildren();
  progressPanel.classList.remove("is-complete");
  downloadButton.disabled = true;
  updateSummary();
  updateProgress(0, emails.length, emails[0]);

  for (let index = 0; index < emails.length; index += 1) {
    if (index > 0) {
      await new Promise((resolve) => window.setTimeout(resolve, REQUEST_DELAY_MS));
    }

    const result = await lookupEmail(emails[index]);
    completedResults.push(result);
    renderResult(result);
    updateSummary();
    updateProgress(index + 1, emails.length, emails[index]);
  }

  isChecking = false;
  progressPanel.classList.add("is-complete");
  submitButton.disabled = false;
  downloadButton.disabled = false;
  submitButton.querySelector(".button-label").textContent = "[ cek lagi ]";
  progressText.textContent = `selesai · ${emails.length} email`;
}

function downloadReport() {
  if (!completedResults.length || isChecking) return;

  const successful = completedResults.filter((result) => result.status !== "error");
  const clear = successful.filter((result) => result.status === "clear").length;
  const clearPercentage = successful.length
    ? `${Math.round((clear / successful.length) * 100)}%`
    : "Tidak tersedia";
  const lines = [
    "RINGKASAN PEMERIKSAAN EMAIL",
    `Waktu: ${new Date().toLocaleString("id-ID")}`,
    `Email berhasil diperiksa: ${successful.length}`,
    `Tanpa temuan: ${clearPercentage}`,
    `Ada paparan: ${successful.length - clear}`,
    `Pemeriksaan gagal: ${completedResults.length - successful.length}`,
    "",
    "DETAIL",
  ];

  completedResults.forEach((result) => {
    const status = result.status === "clear"
      ? "Tidak ditemukan"
      : result.status === "exposed"
        ? "Ada paparan"
        : "Pemeriksaan gagal";
    lines.push("", `${result.email} — ${status}`);
    if (result.breaches?.length) lines.push(`Temuan: ${result.breaches.join(", ")}`);
    if (result.message) lines.push(`Keterangan: ${result.message}`);
  });

  lines.push(
    "",
    "Catatan: Persentase tanpa temuan bukan persentase keamanan akun dan bukan jaminan aman.",
    "Sumber data: XposedOrNot API."
  );

  const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = `hasil-pemeriksaan-email-${new Date().toISOString().slice(0, 10)}.txt`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

emailInput.addEventListener("input", () => {
  setInputError("");
  updateInputCount();
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (isChecking) return;

  const emails = getEmailAddresses(emailInput.value);
  if (!emails.length) {
    setInputError("Masukkan email.");
    emailInput.focus();
    return;
  }

  if (emails.length > MAX_EMAILS) {
    setInputError(`Maksimal ${MAX_EMAILS} email.`);
    emailInput.focus();
    return;
  }

  const invalidEmails = emails.filter((email) => !isValidEmail(email));
  if (invalidEmails.length) {
    setInputError(`Format email tidak valid: ${invalidEmails.join(", ")}`);
    emailInput.focus();
    return;
  }

  if (!consentInput.checked) {
    setInputError("Centang persetujuan untuk lanjut.");
    consentInput.focus();
    return;
  }

  setInputError("");
  resultsSection.hidden = false;
  resultsSection.scrollIntoView({ behavior: "smooth", block: "start" });
  await runChecks(emails);
});

downloadButton.addEventListener("click", downloadReport);
