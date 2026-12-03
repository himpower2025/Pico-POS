
/**
 * Currency configuration and formatting utilities.
 * All monetary amounts (menu prices, costs, orders, expenses) are stored
 * directly in the store's selected currency (1:1, no USD rate multiplication).
 */

export const CURRENCY_CONFIG: Record<string, { rate: number; symbol: string; decimals: number }> = {
  'USD': { rate: 1.0, symbol: '$', decimals: 2 },
  'KRW': { rate: 1.0, symbol: '₩', decimals: 0 },
  'NPR': { rate: 1.0, symbol: 'Rs.', decimals: 0 },
  'EUR': { rate: 1.0, symbol: '€', decimals: 2 },
  'INR': { rate: 1.0, symbol: '₹', decimals: 2 },
};

/**
 * Retrieves the configuration (symbol, decimals) for a specific currency code,
 * supporting customized configurations loaded from localStorage.
 */
export const getCurrencyConfig = (currencyCode: string): { rate: number; symbol: string; decimals: number } => {
  try {
    const savedCustom = localStorage.getItem('pico_custom_currencies');
    if (savedCustom) {
      const parsed = JSON.parse(savedCustom);
      if (parsed[currencyCode]) {
        return {
          ...parsed[currencyCode],
          rate: 1.0
        };
      }
    }
  } catch (e) {
    console.error('Error loading custom currency config:', e);
  }
  return CURRENCY_CONFIG[currencyCode] || CURRENCY_CONFIG['USD'];
};

/**
 * Formats an amount directly in the store's selected currency (without exchange rate multiplication).
 * @param amount The amount in the store's currency
 * @param currencyCode The store currency code (USD, KRW, NPR, EUR, INR or custom)
 * @returns Formatted string with symbol and value
 */
export const formatCurrency = (amount: number, currencyCode: string = 'USD'): string => {
  const config = getCurrencyConfig(currencyCode);
  const safeAmount = Number.isFinite(amount) ? amount : 0;

  // Try using Intl formatting if the currencyCode is standard ISO
  const isStandardIso = /^[A-Z]{3}$/.test(currencyCode);
  if (isStandardIso) {
    try {
      const locale =
        currencyCode === 'KRW' ? 'ko-KR' :
        currencyCode === 'NPR' ? 'en-NP' :
        currencyCode === 'INR' ? 'en-IN' :
        'en-US';

      return new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: currencyCode,
        minimumFractionDigits: config.decimals,
        maximumFractionDigits: config.decimals,
      }).format(safeAmount);
    } catch (e) {
      // Fallback if formatting fails
    }
  }

  // Safe Manual Fallback for custom currencies or invalid codes
  const formattedNumber = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: config.decimals,
    maximumFractionDigits: config.decimals,
  }).format(safeAmount);

  return `${config.symbol}${formattedNumber}`;
};

/**
 * Normalizes/rounds a numeric amount to the currency's decimal precision directly (no exchange rate multiplication).
 * @param amount The amount in the store's currency
 * @param currencyCode The store currency code
 * @returns Normalized numeric value
 */
export const convertCurrency = (amount: number, currencyCode: string = 'USD'): number => {
  const config = getCurrencyConfig(currencyCode);
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  return config.decimals === 0 ? Math.round(safeAmount) : Number(safeAmount.toFixed(config.decimals));
};
