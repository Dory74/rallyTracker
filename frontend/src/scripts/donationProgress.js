/*
 * This file updates the donation preview panel.
 * It fetches the JustGiving fundraising page XML endpoint.
 * It saves the last successful result in localStorage.
 * If the endpoint is offline, it displays the saved result and last online time.
 */

const FUNDRAISING_PAGE_SLUG = 'notsofabia2026';
const FUNDRAISING_TARGET_GBP = 500;
const SAVED_DONATION_DATA_KEY = 'not-so-fabia-donation-progress';
const DEFAULT_SAVED_DONATION_DATA = {
  totalRaised: 239.05,
  supporterCount: 0,
  targetAmount: FUNDRAISING_TARGET_GBP,
  lastOnlineAt: '',
};

/**
 * Reads the JustGiving app id from Vite environment variables.
 *
 * Parameters: none.
 * Returns: the app id string, or an empty string when it is not configured.
 */
function getJustGivingAppId() {
  const appId = import.meta.env.VITE_JUSTGIVING_APP_ID;

  if (typeof appId === 'string') {
    return appId.trim();
  }

  return '';
}

/**
 * Builds the JustGiving endpoint URL for the fundraising page.
 *
 * Parameters:
 * - appId: the JustGiving app id from the env file.
 * Returns: the endpoint URL string.
 */
function buildDonationEndpoint(appId) {
  return `http://api.justgiving.com/${appId}/v1/fundraising/pages/page/${FUNDRAISING_PAGE_SLUG}`;
}

/**
 * Finds a text value in an XML document by tag name.
 *
 * Parameters:
 * - xmlDocument: the parsed XML document.
 * - tagName: the XML tag to find.
 * Returns: the tag text, or an empty string if the tag does not exist.
 */
function getXmlText(xmlDocument, tagName) {
  const matchingElements = xmlDocument.getElementsByTagName(tagName);

  if (matchingElements.length === 0) {
    return '';
  }

  return matchingElements[0].textContent.trim();
}

/**
 * Converts the JustGiving XML response into donation data used by the UI.
 *
 * Parameters:
 * - xmlText: the raw XML response body.
 * Returns: a donation data object.
 */
function parseDonationXml(xmlText) {
  const parser = new DOMParser();
  const xmlDocument = parser.parseFromString(xmlText, 'application/xml');
  const parserErrors = xmlDocument.getElementsByTagName('parsererror');

  if (parserErrors.length > 0) {
    throw new Error('JustGiving response was not valid XML.');
  }

  const totalRaisedText = getXmlText(xmlDocument, 'grandTotalRaisedExcludingGiftAid');
  const supporterCountText = getXmlText(xmlDocument, 'numberOfDonations');
  const totalRaised = Number(totalRaisedText);
  const supporterCount = Number(supporterCountText);

  if (!Number.isFinite(totalRaised)) {
    throw new Error('JustGiving response did not include a valid donation total.');
  }

  return {
    totalRaised,
    supporterCount: Number.isFinite(supporterCount) ? supporterCount : 0,
    targetAmount: FUNDRAISING_TARGET_GBP,
  };
}

/**
 * Reads the saved donation data from localStorage.
 *
 * Parameters: none.
 * Returns: the saved donation data object, or null if none exists.
 */
function readSavedDonationData() {
  const savedValue = window.localStorage.getItem(SAVED_DONATION_DATA_KEY);

  if (!savedValue) {
    return DEFAULT_SAVED_DONATION_DATA;
  }

  try {
    return JSON.parse(savedValue);
  } catch (error) {
    return DEFAULT_SAVED_DONATION_DATA;
  }
}

/**
 * Checks whether the important donation values changed.
 *
 * Parameters:
 * - savedDonationData: the currently saved donation data.
 * - nextDonationData: the latest donation data from JustGiving.
 * Returns: true when the saved values should be replaced.
 */
function hasDonationDataChanged(savedDonationData, nextDonationData) {
  if (!savedDonationData) {
    return true;
  }

  if (savedDonationData.totalRaised !== nextDonationData.totalRaised) {
    return true;
  }

  if (savedDonationData.supporterCount !== nextDonationData.supporterCount) {
    return true;
  }

  if (savedDonationData.targetAmount !== nextDonationData.targetAmount) {
    return true;
  }

  return false;
}

/**
 * Saves donation data from a successful endpoint response.
 *
 * Parameters:
 * - donationData: the latest donation data from JustGiving.
 * Returns: the saved donation data object with lastOnlineAt added.
 */
function saveDonationData(donationData) {
  const savedDonationData = {
    ...donationData,
    lastOnlineAt: new Date().toISOString(),
  };

  window.localStorage.setItem(SAVED_DONATION_DATA_KEY, JSON.stringify(savedDonationData));

  return savedDonationData;
}

/**
 * Formats a currency amount for the donation panel.
 *
 * Parameters:
 * - amount: the amount in pounds.
 * Returns: a formatted GBP string.
 */
function formatCurrency(amount) {
  return new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: 'GBP',
    minimumFractionDigits: 2,
  }).format(amount);
}

/**
 * Formats a saved timestamp for the donation panel status.
 *
 * Parameters:
 * - isoTimestamp: an ISO date string.
 * Returns: a readable date and time.
 */
function formatLastOnlineTime(isoTimestamp) {
  if (!isoTimestamp) {
    return 'not yet checked from this browser';
  }

  return new Date(isoTimestamp).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Gets a DOM element by id for the donation panel.
 *
 * Parameters:
 * - id: the element id to find.
 * Returns: the matching element, or null if it is missing.
 */
function getDonationElement(id) {
  return document.getElementById(id);
}

/**
 * Updates the donation panel with live or saved data.
 *
 * Parameters:
 * - donationData: donation data to display.
 * - statusMessage: text explaining whether the data is live or cached.
 * Returns: nothing.
 */
function renderDonationProgress(donationData, statusMessage) {
  const amountElement = getDonationElement('donation-amount');
  const targetElement = getDonationElement('donation-target');
  const meterElement = getDonationElement('donation-meter');
  const fillElement = getDonationElement('donation-meter-fill');
  const percentElement = getDonationElement('donation-percent');
  const supportersElement = getDonationElement('donation-supporters');
  const statusElement = getDonationElement('donation-status');
  const tabAmountElement = getDonationElement('donation-tab-amount');

  if (!amountElement || !targetElement || !meterElement || !fillElement) {
    return;
  }

  const rawPercent = (donationData.totalRaised / donationData.targetAmount) * 100;
  const displayPercent = Math.max(0, Math.min(rawPercent, 100));
  const roundedPercent = Math.round(rawPercent);

  amountElement.textContent = formatCurrency(donationData.totalRaised);
  targetElement.textContent = `raised of ${formatCurrency(donationData.targetAmount)} minimum target`;
  meterElement.setAttribute('aria-label', `Donation progress: ${roundedPercent} percent`);
  fillElement.style.width = `${displayPercent}%`;

  if (tabAmountElement) {
    tabAmountElement.textContent = `${formatCurrency(donationData.totalRaised)} raised`;
  }

  if (percentElement) {
    percentElement.textContent = `${roundedPercent}%`;
  }

  if (supportersElement) {
    supportersElement.textContent = `${donationData.supporterCount} supporters`;
  }

  if (statusElement) {
    statusElement.textContent = statusMessage;
  }
}

/**
 * Shows the default empty donation state when no saved data exists.
 *
 * Parameters:
 * - statusMessage: text explaining why no donation data is available.
 * Returns: nothing.
 */
function renderEmptyDonationProgress(statusMessage) {
  renderDonationProgress(
    {
      totalRaised: 0,
      supporterCount: 0,
      targetAmount: FUNDRAISING_TARGET_GBP,
    },
    statusMessage
  );
}

/**
 * Fetches JustGiving data, updates saved data if needed, and renders the panel.
 *
 * Parameters: none.
 * Returns: a promise that resolves when the panel has been updated.
 */
export async function updateDonationProgress() {
  const appId = getJustGivingAppId();

  if (!appId || appId === 'replace_with_justgiving_app_id') {
    const savedDonationData = readSavedDonationData();
    const lastOnline = formatLastOnlineTime(savedDonationData.lastOnlineAt);

    renderDonationProgress(
      savedDonationData,
      `App id missing. Showing saved total. Last online: ${lastOnline}.`
    );
    return;
  }

  try {
    const endpoint = buildDonationEndpoint(appId);
    const response = await fetch(endpoint);

    if (!response.ok) {
      throw new Error(`JustGiving returned ${response.status}.`);
    }

    const xmlText = await response.text();
    const nextDonationData = parseDonationXml(xmlText);
    const savedDonationData = readSavedDonationData();
    let displayedDonationData = savedDonationData;

    if (hasDonationDataChanged(savedDonationData, nextDonationData)) {
      displayedDonationData = saveDonationData(nextDonationData);
    } else {
      displayedDonationData = saveDonationData(savedDonationData);
    }

    renderDonationProgress(displayedDonationData, 'Online now. JustGiving total updated successfully.');
  } catch (error) {
    const savedDonationData = readSavedDonationData();

    if (savedDonationData) {
      const lastOnline = formatLastOnlineTime(savedDonationData.lastOnlineAt);
      renderDonationProgress(savedDonationData, `Offline mode. Last online: ${lastOnline}.`);
      return;
    }

    renderEmptyDonationProgress('JustGiving is offline and no saved total exists yet.');
  }
}
