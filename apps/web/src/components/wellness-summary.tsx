import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { shiftDate, weekStart, wellnessDate } from '@ht/shared/wellness';
import { api } from '../services/api';
import { ErrorMessage } from './common';

type Range = { min: number; max: number };
type Day = {
  date: string;
  calories: number | null;
  protein: number | null;
  water: number;
  strength: Range | null;
  cardio: number | null;
  incomplete: boolean;
};
type Summary = { pending: number; weeklySeconds: number; days: Day[] };
function exerciseTotal(strength: Range | null, cardio: number | null) {
  if (strength && cardio !== null)
    return `${strength.min + cardio}–${strength.max + cardio}`;
  if (strength) return `${strength.min}–${strength.max}`;
  return cardio ?? '—';
}
function sumKnown(values: (number | null)[]) {
  const numbers = values.flatMap((value) => value ?? []);
  return numbers.length
    ? Math.round(numbers.reduce((sum, value) => sum + value, 0) * 10) / 10
    : null;
}
export function WellnessSummary() {
  const date = wellnessDate();
  const currentWeek = weekStart(date);
  const [selectedWeek, setSelectedWeek] = useState(currentWeek);
  const result = useQuery({
    queryKey: ['wellness-summary', date],
    queryFn: ({ signal }) =>
      api<Summary>(`/wellness/summary?date=${date}`, 'GET', undefined, {
        signal,
      }),
  });
  const history = useQuery({
    queryKey: ['wellness-summary', selectedWeek],
    enabled: selectedWeek !== currentWeek,
    queryFn: ({ signal }) =>
      api<Summary>(`/wellness/summary?date=${selectedWeek}`, 'GET', undefined, {
        signal,
      }),
  });
  const today = result.data?.days.find((day) => day.date === date);
  const days =
    (selectedWeek === currentWeek
      ? result.data?.days
      : history.data?.days
    )?.filter((day) => day.date <= date) ?? [];
  const min = sumKnown(days.map((day) => day.strength?.min ?? null));
  const max = sumKnown(days.map((day) => day.strength?.max ?? null));
  const weeklyStrength = min === null || max === null ? null : { min, max };
  const weeklyCardio = sumKnown(days.map((day) => day.cardio));
  return (
    <section className="panel wellness-panel">
      <h2>Cardio, alimentação e hidratação</h2>
      {result.isPending && <p role="status">Carregando seus indicadores…</p>}
      <ErrorMessage error={result.error} />
      {today && result.data && (
        <>
          <div className="wellness-fields">
            <Link to="/cardio">
              Cardio · {result.data.pending} pendente(s) ·{' '}
              {Math.round(result.data.weeklySeconds / 60)} min na semana
            </Link>
            <Link to="/alimentacao">
              Alimentação · {today.calories ?? '—'} kcal ·{' '}
              {today.protein ?? '—'} g de proteína
            </Link>
            <Link to="/hidratacao">Hidratação · {today.water} ml</Link>
          </div>
          {today.incomplete && (
            <p className="muted">
              O consumo inclui apenas os nutrientes preenchidos.
            </p>
          )}
          <h3>Gasto estimado com exercícios</h3>
          <p className="muted">
            Valores em kcal. O total soma as sessões com dados suficientes.
            Musculação usa a duração informada. Quando ela fica em branco, o
            cálculo usa o tempo entre início e conclusão.
          </p>
          <div className="wellness-actions">
            <button
              onClick={() => setSelectedWeek(shiftDate(selectedWeek, -7))}
            >
              Semana anterior
            </button>
            <span>
              {selectedWeek} a {shiftDate(selectedWeek, 6)}
            </span>
            <button
              disabled={selectedWeek >= currentWeek}
              onClick={() => setSelectedWeek(shiftDate(selectedWeek, 7))}
            >
              Próxima semana
            </button>
          </div>
          {selectedWeek !== currentWeek && history.isPending && (
            <p role="status">Carregando semana…</p>
          )}
          <ErrorMessage error={history.error} />
          <div className="wellness-table">
            <table>
              <thead>
                <tr>
                  <th>Dia</th>
                  <th>Ingestão</th>
                  <th>Musculação</th>
                  <th>Cardio</th>
                  <th>Total exercício</th>
                </tr>
              </thead>
              <tbody>
                {days.map((day) => (
                  <tr key={day.date}>
                    <td>{day.date}</td>
                    <td>{day.calories ?? '—'}</td>
                    <td>
                      {day.strength
                        ? `${day.strength.min}–${day.strength.max}`
                        : '—'}
                    </td>
                    <td>{day.cardio ?? '—'}</td>
                    <td>{exerciseTotal(day.strength, day.cardio)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Total da semana</th>
                  <td>{sumKnown(days.map((day) => day.calories)) ?? '—'}</td>
                  <td>
                    {weeklyStrength
                      ? `${weeklyStrength.min}–${weeklyStrength.max}`
                      : '—'}
                  </td>
                  <td>{weeklyCardio ?? '—'}</td>
                  <td>{exerciseTotal(weeklyStrength, weeklyCardio)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="muted">
            Para estimar caminhada em esteira, registre peso, duração,
            velocidade ou distância e inclinação média confirmada em
            porcentagem.
          </p>
          <Link to="/configuracoes">Ajustar perfil físico e metas</Link>
        </>
      )}
    </section>
  );
}
