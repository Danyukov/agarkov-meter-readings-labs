// A custom stateless function for the apartment meter domain.
export function consumption(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Ожидается JSON-объект.');
  const { previous, current, tariff } = body;
  for (const [key, value] of Object.entries({ previous, current, tariff })) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1e9)
      throw new Error(`${key}: требуется число от 0 до 1 000 000 000.`);
  }
  if (current < previous) throw new Error('Текущее показание не может быть меньше предыдущего.');
  const used = Math.round((current - previous) * 1e6) / 1e6;
  return { consumption: used, estimatedCost: Math.round(used * tariff * 100) / 100, tariff };
}
