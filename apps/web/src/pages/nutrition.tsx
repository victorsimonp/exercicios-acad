import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import {
  nutritionTotals,
  shiftDate,
  weekStart,
  wellnessDate,
  type Estimate,
  type Food,
  type Goals,
  type Meal,
  type Water,
} from '@ht/shared/wellness';
import { ErrorMessage, PageTitle } from '../components/common';
import { api } from '../services/api';

type Log = { meals: Meal[]; water: Water[] };
const mealNames = ['Café da manhã', 'Almoço', 'Lanche', 'Jantar', 'Ceia'];
const blankFood: Food = {
  name: '',
  quantity: null,
  unit: '',
  calories: null,
  protein_g: null,
  carbs_g: null,
  fat_g: null,
  notes: '',
  source: 'manual',
};
const blankMeal = (date: string): Meal => ({
  id: '',
  date,
  time: new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date()),
  name: mealNames[0],
  description: '',
  items: [{ ...blankFood }],
  estimate: null,
});
const confidenceLabel = { low: 'baixa', medium: 'média', high: 'alta' };
const sourceLabel = {
  manual: 'Informado manualmente',
  groq: 'Estimado pela Groq',
  taco: 'Estimado pela tabela TACO',
  corrected: 'Estimativa corrigida',
};
const macroFields = [
  ['calories', 'Calorias (kcal)'],
  ['protein_g', 'Proteínas (g)'],
  ['carbs_g', 'Carboidratos (g)'],
  ['fat_g', 'Gorduras (g)'],
] as const;

function MealEditor({
  initial,
  onDone,
}: {
  initial: Meal;
  onDone: () => void;
}) {
  const [meal, setMeal] = useState(initial);
  const [description, setDescription] = useState(initial.description);
  const save = useMutation({
    mutationFn: (value: Meal) =>
      api(
        meal.id ? `/meals/${meal.id}` : '/meals',
        meal.id ? 'PATCH' : 'POST',
        value,
      ),
    onSuccess: onDone,
  });
  const analyze = useMutation({
    mutationFn: () =>
      api<Estimate & { foods: Omit<Food, 'notes'>[] }>(
        '/ai/groq/analyze',
        'POST',
        { description },
      ),
    onSuccess: ({ foods, confidence, assumptions }) =>
      setMeal((current) => ({
        ...current,
        estimate: { confidence, assumptions },
        items: foods.map((food) => ({ ...food, notes: '' })),
      })),
  });
  function updateFood(index: number, changes: Partial<Food>) {
    setMeal((current) => ({
      ...current,
      items: current.items.map((food, i) =>
        index === i
          ? {
              ...food,
              ...changes,
              source: ['groq', 'taco'].includes(food.source)
                ? 'corrected'
                : food.source,
            }
          : food,
      ),
    }));
  }
  const busy = save.isPending || analyze.isPending;
  return (
    <form
      className="panel wellness-panel wellness-form"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate({ ...meal, description });
      }}
    >
      <h2>{meal.id ? 'Editar refeição' : 'Nova refeição'}</h2>
      <div className="wellness-fields">
        <label>
          Refeição
          <input
            required
            maxLength={120}
            list="meal-types"
            value={meal.name}
            onChange={(event) => setMeal({ ...meal, name: event.target.value })}
          />
        </label>
        <datalist id="meal-types">
          {mealNames.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <label>
          Data
          <input
            required
            type="date"
            value={meal.date}
            onChange={(event) => setMeal({ ...meal, date: event.target.value })}
          />
        </label>
        <label>
          Horário
          <input
            required
            type="time"
            value={meal.time}
            onChange={(event) => setMeal({ ...meal, time: event.target.value })}
          />
        </label>
      </div>
      <label>
        Descrição da refeição
        <textarea
          maxLength={2000}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </label>
      <div className="wellness-actions">
        <button
          type="button"
          className="secondary"
          disabled={busy || description.trim().length < 5}
          onClick={() => analyze.mutate()}
        >
          {analyze.isPending ? 'Analisando…' : 'Estimar com Groq'}
        </button>
        <Link to="/configuracoes">Configurar Groq</Link>
      </div>
      {meal.items.some((food) => food.name.trim()) && (
        <p className="muted">
          Uma nova análise substitui os alimentos do rascunho atual.
        </p>
      )}
      {meal.estimate && (
        <div className="notice">
          <p>
            Análise da refeição · Confiança declarada pela Groq{' '}
            {confidenceLabel[meal.estimate.confidence]}. Revise os valores antes
            de salvar.
          </p>
          <ul>
            {meal.estimate.assumptions.map((assumption, index) => (
              <li key={index}>{assumption}</li>
            ))}
          </ul>
        </div>
      )}
      {meal.items.map((food, index) => (
        <fieldset key={index} className="wellness-fields" disabled={busy}>
          <legend>
            Alimento {index + 1} · {sourceLabel[food.source]}
          </legend>
          <label>
            Nome
            <input
              required
              maxLength={120}
              value={food.name}
              onChange={(event) =>
                updateFood(index, { name: event.target.value })
              }
            />
          </label>
          <label>
            Unidade
            <input
              maxLength={40}
              value={food.unit}
              onChange={(event) =>
                updateFood(index, { unit: event.target.value })
              }
            />
          </label>
          {([['quantity', 'Quantidade'], ...macroFields] as const).map(
            ([field, label]) => (
              <label key={field}>
                {label}
                <input
                  type="number"
                  min="0"
                  step="any"
                  placeholder="Desconhecido"
                  value={food[field] ?? ''}
                  onChange={(event) =>
                    updateFood(index, {
                      [field]:
                        event.target.value === ''
                          ? null
                          : Number(event.target.value),
                    })
                  }
                />
              </label>
            ),
          )}
          <label>
            Observações
            <input
              maxLength={500}
              value={food.notes}
              onChange={(event) =>
                updateFood(index, { notes: event.target.value })
              }
            />
          </label>
          <button
            type="button"
            className="secondary"
            onClick={() =>
              setMeal({
                ...meal,
                items: meal.items.filter((_, i) => i !== index),
              })
            }
          >
            Excluir alimento
          </button>
        </fieldset>
      ))}
      <div className="wellness-actions">
        <button
          type="button"
          className="secondary"
          disabled={busy || meal.items.length >= 40}
          onClick={() =>
            setMeal({ ...meal, items: [...meal.items, { ...blankFood }] })
          }
        >
          Adicionar alimento
        </button>
        <button className="primary" disabled={busy || !meal.items.length}>
          Salvar refeição
        </button>
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={onDone}
        >
          Cancelar
        </button>
      </div>
      <ErrorMessage error={save.error ?? analyze.error} />
    </form>
  );
}

function WaterLog({
  date,
  entries,
  goal,
  refresh,
}: {
  date: string;
  entries: Water[];
  goal?: number;
  refresh: () => void;
}) {
  const [ml, setMl] = useState('');
  const [edit, setEdit] = useState<string | null>(null);
  const total = entries.reduce((sum, row) => sum + row.ml, 0);
  const progress = goal ? Math.round((total / goal) * 100) : null;
  const save = useMutation({
    mutationFn: (value: number) =>
      api(edit ? `/water/${edit}` : '/water', edit ? 'PATCH' : 'POST', {
        date,
        ml: value,
      }),
    onSuccess: () => {
      setMl('');
      setEdit(null);
      refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/water/${id}`, 'DELETE'),
    onSuccess: () => {
      setMl('');
      setEdit(null);
      refresh();
    },
  });
  const busy = save.isPending || remove.isPending;
  return (
    <section className="panel wellness-panel">
      <h2>Hidratação</h2>
      <p>
        <strong>{total.toLocaleString('pt-BR')} ml</strong>{' '}
        {goal
          ? `de ${goal.toLocaleString('pt-BR')} ml · ${progress}% da meta pessoal`
          : 'registrados no dia'}
      </p>
      {goal && (
        <progress
          aria-label="Meta pessoal de hidratação"
          value={Math.min(total, goal)}
          max={goal}
        />
      )}
      <p>
        <Link to="/configuracoes">Configurar meta pessoal</Link>
      </p>
      <div className="wellness-actions">
        {[150, 200, 250, 500].map((value) => (
          <button
            className="secondary"
            key={value}
            type="button"
            disabled={busy || !!edit}
            onClick={() => save.mutate(value)}
          >
            +{value} ml
          </button>
        ))}
      </div>
      <form
        className="wellness-actions"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(Number(ml));
        }}
      >
        <label>
          {edit ? 'Corrigir registro (ml)' : 'Quantidade personalizada (ml)'}
          <input
            required
            type="number"
            min={1}
            max={10000}
            value={ml}
            onChange={(event) => setMl(event.target.value)}
          />
        </label>
        <button className="primary" disabled={busy}>
          {edit ? 'Salvar correção' : 'Registrar água'}
        </button>
        {edit && (
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setEdit(null);
              setMl('');
            }}
          >
            Cancelar edição
          </button>
        )}
      </form>
      <ErrorMessage error={save.error ?? remove.error} />
      {entries.map((row) => (
        <div key={row.id} className="wellness-actions">
          <strong>{row.ml} ml</strong>
          <button
            className="secondary"
            disabled={busy}
            onClick={() => {
              setEdit(row.id);
              setMl(String(row.ml));
            }}
          >
            Editar
          </button>
          <button
            className="secondary"
            disabled={busy}
            onClick={() => remove.mutate(row.id)}
          >
            Excluir
          </button>
        </div>
      ))}
    </section>
  );
}

export function NutritionPage({ hydration = false }: { hydration?: boolean }) {
  const [date, setDate] = useState(wellnessDate);
  const [meal, setMeal] = useState<Meal>();
  const cache = useQueryClient();
  const query = useQuery({
    queryKey: ['wellness-log', date],
    queryFn: ({ signal }) =>
      api<Log>(`/wellness/log?date=${date}`, 'GET', undefined, { signal }),
    staleTime: 30_000,
  });
  const settings = useQuery({
    queryKey: ['wellness-settings'],
    queryFn: ({ signal }) =>
      api<{ goals: Goals }>('/wellness/settings', 'GET', undefined, { signal }),
    staleTime: 60_000,
  });
  const goals = settings.data?.goals;
  function refresh() {
    void cache.invalidateQueries({ queryKey: ['wellness-log'] });
    void cache.invalidateQueries({ queryKey: ['wellness-summary'] });
  }
  const remove = useMutation({
    mutationFn: (id: string) => api(`/meals/${id}`, 'DELETE'),
    onSuccess: refresh,
  });
  const meals = query.data?.meals.filter((row) => row.date === date) ?? [];
  const entries = query.data?.water.filter((row) => row.date === date) ?? [];
  const day = nutritionTotals(meals);
  const monday = weekStart(date);
  const week = Array.from({ length: 7 }, (_, index) =>
    shiftDate(monday, index),
  );
  const tracked = (start: string) =>
    query.data?.meals.filter(
      (row) => row.date >= start && row.date < shiftDate(start, 7),
    ) ?? [];
  const weekly = nutritionTotals(tracked(monday));
  const previous = nutritionTotals(tracked(shiftDate(monday, -7)));
  const distribution = [
    { label: 'Proteínas', amount: day.protein, factor: 4 },
    { label: 'Carboidratos', amount: day.carbs, factor: 4 },
    { label: 'Gorduras', amount: day.fat, factor: 9 },
  ];
  const macroEnergy = distribution.reduce(
    (sum, item) => sum + (item.amount ?? 0) * item.factor,
    0,
  );
  return (
    <>
      <PageTitle
        title={hydration ? 'Hidratação' : 'Alimentação'}
        description={
          hydration
            ? 'Registre água e acompanhe sua meta pessoal.'
            : 'Registre refeições, macronutrientes e água.'
        }
      />
      <section className="panel wellness-panel wellness-actions">
        <label>
          Data do registro
          <input
            type="date"
            value={date}
            onChange={(event) => {
              if (event.target.value) {
                setDate(event.target.value);
                setMeal(undefined);
              }
            }}
          />
        </label>
        <Link to={hydration ? '/alimentacao' : '/hidratacao'}>
          {hydration ? 'Ver alimentação' : 'Ver hidratação'}
        </Link>
      </section>
      <ErrorMessage error={query.error ?? settings.error ?? remove.error} />
      {query.isPending && <p role="status">Carregando registros…</p>}
      {query.data && (
        <>
          {!hydration && (
            <>
              <section className="panel wellness-panel">
                <h2>Consumo do dia</h2>
                <p>
                  {meals.length} refeições ·{' '}
                  {entries.reduce((sum, row) => sum + row.ml, 0)} ml de água
                </p>
                <dl className="wellness-fields">
                  {(
                    [
                      ['calories', 'Calorias', 'kcal'],
                      ['protein', 'Proteínas', 'g'],
                      ['carbs', 'Carboidratos', 'g'],
                      ['fat', 'Gorduras', 'g'],
                    ] as const
                  ).map(([key, label, unit]) => (
                    <div key={key}>
                      <dt>{label}</dt>
                      <dd>
                        {day[key] ?? '—'} {unit}
                        {goals?.[key] ? ` / ${goals[key]} ${unit}` : ''}
                      </dd>
                    </div>
                  ))}
                </dl>
                {day.incomplete && (
                  <p className="muted">
                    Totais parciais. Alguns alimentos têm nutrientes
                    desconhecidos.
                  </p>
                )}
                {macroEnergy > 0 && (
                  <div>
                    <h3>Distribuição da energia dos macros registrados</h3>
                    {distribution.map((item) => (
                      <div key={item.label}>
                        {item.label} ·{' '}
                        {Math.round(
                          (((item.amount ?? 0) * item.factor) / macroEnergy) *
                            100,
                        )}
                        %{' '}
                        <progress
                          aria-label={item.label}
                          max={macroEnergy}
                          value={(item.amount ?? 0) * item.factor}
                        />
                      </div>
                    ))}
                  </div>
                )}
                <button
                  className="primary"
                  onClick={() => setMeal(blankMeal(date))}
                >
                  Adicionar refeição
                </button>
              </section>
              {meal && (
                <MealEditor
                  key={meal.id || 'new'}
                  initial={meal}
                  onDone={() => {
                    setMeal(undefined);
                    refresh();
                  }}
                />
              )}
              <section className="panel wellness-panel">
                <h2>Refeições registradas</h2>
                {!meals.length && <p>Sem refeições nesta data.</p>}
                {meals.map((row) => (
                  <article key={row.id}>
                    <h3>
                      {row.time} · {row.name}
                    </h3>
                    <p>
                      {nutritionTotals([row]).calories ?? '—'} kcal ·{' '}
                      {row.items.map((food) => food.name).join(', ')}
                    </p>
                    <div className="wellness-actions">
                      <button
                        className="secondary"
                        onClick={() => setMeal(row)}
                      >
                        Editar refeição
                      </button>
                      <button
                        className="secondary"
                        disabled={remove.isPending}
                        onClick={() => remove.mutate(row.id)}
                      >
                        Excluir refeição
                      </button>
                    </div>
                  </article>
                ))}
              </section>
            </>
          )}
          <WaterLog
            key={date}
            date={date}
            entries={entries}
            goal={goals?.water}
            refresh={refresh}
          />
          <section className="panel wellness-panel">
            <h2>Evolução semanal</h2>
            {!hydration && (
              <p>
                Energia registrada · Semana selecionada {weekly.calories ?? '—'}{' '}
                kcal · Semana anterior {previous.calories ?? '—'} kcal
              </p>
            )}
            <div className="wellness-table">
              <table>
                <thead>
                  <tr>
                    <th>Data</th>
                    {!hydration && <th>Consumo (kcal)</th>}
                    <th>Água (ml)</th>
                  </tr>
                </thead>
                <tbody>
                  {week.map((day) => (
                    <tr key={day}>
                      <td>
                        <button
                          className="secondary"
                          onClick={() => {
                            setDate(day);
                            setMeal(undefined);
                          }}
                        >
                          {day}
                        </button>
                      </td>
                      {!hydration && (
                        <td>
                          {nutritionTotals(
                            query.data.meals.filter((row) => row.date === day),
                          ).calories ?? '—'}
                        </td>
                      )}
                      <td>
                        {query.data.water
                          .filter((row) => row.date === day)
                          .reduce((sum, row) => sum + row.ml, 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </>
  );
}
