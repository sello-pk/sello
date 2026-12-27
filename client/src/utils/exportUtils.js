/**
 * Export Utilities
 * Functions to export data to CSV
 */

/**
 * Convert data array to CSV format
 */
export const convertToCSV = (data, headers) => {
  if (!data || data.length === 0) {
    return "";
  }

  // Use provided headers or extract from first object
  const csvHeaders = headers || Object.keys(data[0]);

  // Create header row
  const headerRow = csvHeaders
    .map((header) => {
      // Handle nested headers like "user.name"
      const headerLabel = typeof header === "object" ? header.label : header;
      return `"${String(headerLabel).replace(/"/g, '""')}"`;
    })
    .join(",");

  // Create data rows
  const dataRows = data.map((row) => {
    return csvHeaders
      .map((header) => {
        // Handle nested paths like "user.name" or function accessors
        let value = "";
        if (typeof header === "object" && header.accessor) {
          value =
            typeof header.accessor === "function"
              ? header.accessor(row)
              : getNestedValue(row, header.accessor);
        } else if (typeof header === "string") {
          value = getNestedValue(row, header);
        } else {
          value = row[header];
        }

        // Format value
        if (value === null || value === undefined) {
          value = "";
        } else if (value instanceof Date) {
          value = value.toLocaleDateString();
        } else if (typeof value === "object") {
          value = JSON.stringify(value);
        }

        // Text that starts like a formula is kept as plain text when the file is opened in Excel.
        const safe = typeof value === "string" && /^[=+\-@\t\r]/.test(value) ? `'${value}` : String(value);
        return `"${safe.replace(/"/g, '""')}"`;
      })
      .join(",");
  });

  return [headerRow, ...dataRows].join("\n");
};

/**
 * Get nested value from object using dot notation
 */
const getNestedValue = (obj, path) => {
  if (!path) return "";
  return path.split(".").reduce((current, prop) => {
    return current && current[prop] !== undefined ? current[prop] : "";
  }, obj);
};

/**
 * Download CSV file
 */
export const downloadCSV = (csvContent, filename) => {
  // Add BOM for Excel compatibility with special characters
  const BOM = "\uFEFF";
  const blob = new Blob([BOM + csvContent], {
    type: "text/csv;charset=utf-8;",
  });
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);

  link.setAttribute("href", url);
  link.setAttribute("download", `${filename || "export"}.csv`);
  link.style.visibility = "hidden";

  document.body.appendChild(link);
  link.click();

  // Safely remove the link element
  // Use setTimeout to ensure the click event completes before removal
  setTimeout(() => {
    if (link.parentNode === document.body) {
      document.body.removeChild(link);
    }
    // Clean up
    URL.revokeObjectURL(url);
  }, 0);
};

/**
 * Export data to CSV
 */
export const exportToCSV = (data, headers, filename) => {
  const csv = convertToCSV(data, headers);
  downloadCSV(csv, filename);
};

/**
 * Collect every row that matches the filters, page by page. `load(page, limit)` answers { rows, total }.
 */
export const collectAllRows = async (load, { limit = 100, max = 50000 } = {}) => {
  const rows = [];
  for (let page = 1; rows.length < max; page += 1) {
    const result = await load(page, limit);
    rows.push(...result.rows);
    if (!result.rows.length || rows.length >= result.total) break;
  }
  return rows;
};

/**
 * Format date for export
 */
export const formatDateForExport = (date) => {
  if (!date) return "";
  const d = new Date(date);
  return d.toLocaleDateString("en-GB", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
};

/**
 * Format currency for export
 */
export const formatCurrencyForExport = (amount, currency = "PKR") => {
  if (amount === null || amount === undefined) return "";
  return `${currency} ${Number(amount).toLocaleString("en-US")}`;
};

// Default export for backward compatibility
export default {
  convertToCSV,
  exportToCSV,
  downloadCSV,
  formatDateForExport,
  formatCurrencyForExport,
};
