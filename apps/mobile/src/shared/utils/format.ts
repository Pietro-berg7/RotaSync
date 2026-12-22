function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatCurrency(value: number): string {
  const safeValue = Number.isFinite(value) ? value : 0;

  try {
    const formatted = new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(safeValue);

    return formatted.replace(/\u00A0/g, ' ');
  } catch {
    const sign = safeValue < 0 ? '-' : '';
    const abs = Math.abs(safeValue).toFixed(2);
    const [intPart, decPart] = abs.split('.');
    const groupedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return `${sign}R$ ${groupedInt},${decPart}`;
  }
}

export function formatDocument(doc: string): string {
  const digits = doc.replace(/\D/g, '');

  if (digits.length === 11) {
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9, 11)}`;
  }

  if (digits.length === 14) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12, 14)}`;
  }

  return doc;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso || iso.trim().length === 0) {
    return 'Nunca sincronizado';
  }

  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return 'Nunca sincronizado';
  }

  const day = pad2(date.getDate());
  const month = pad2(date.getMonth() + 1);
  const year = date.getFullYear();
  const hours = pad2(date.getHours());
  const minutes = pad2(date.getMinutes());

  return `${day}/${month}/${year} ${hours}:${minutes}`;
}
