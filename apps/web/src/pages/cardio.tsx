import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import {
  cardioStep,
  elapsedSeconds,
  originalCardio,
  totalSeconds,
  type CardioActual,
  type CardioPlan,
  type CardioSession,
} from '@ht/shared/wellness';
import { Activity, Check, Clock3, Gauge, Mountain, Play, Pause } from 'lucide-react';
import { ErrorMessage, PageTitle } from '../components/common';
import { api } from '../services/api';

type Protocol = { id: string; plan: CardioPlan; isDefault: boolean };
type CardioData = {
  protocols: Protocol[];
  sessions: CardioSession[];
  defaultPlan: CardioPlan;
  weeklySeconds: number;
  weeklyCount: number;
};
const formatTime = (seconds: number) =>
  [Math.floor(seconds / 60), seconds % 60]
    .map((value) => String(value).padStart(2, '0'))
    .join(':');
const unitLabel = { unknown: 'unidade da esteira', percent: '%', degrees: '°' };

function CardioRunner({
  session,
  onDone,
}: {
  session: CardioSession;
  onDone: (session: CardioSession) => void;
}) {
  const plan = session.plan;
  const limit = totalSeconds(plan);
  const [clock, setClock] = useState({
    accumulated: 0,
    startedAt: null as number | null,
  });
  const [now, setNow] = useState(Date.now);
  const [actual, setActual] = useState<CardioActual | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const [sound, setSound] = useState(false);
  const seconds = elapsedSeconds(
    clock.accumulated,
    clock.startedAt,
    now,
    limit,
  );
  const index = cardioStep(plan, seconds);
  const finished = seconds >= limit;
  const cue = finished ? plan.steps.length : index;
  const lastCue = useRef(cue);
  const step = plan.steps[index];
  const elapsedBefore = plan.steps.slice(0, index).reduce((sum, item) => sum + item.seconds, 0);
  const stepElapsed = Math.max(0, seconds - elapsedBefore);
  const stepRemaining = Math.max(0, step.seconds - stepElapsed);
  useEffect(() => {
    if (clock.startedAt === null || finished) return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [clock.startedAt, finished]);
  useEffect(() => {
    const context = audio.current;
    const changed = lastCue.current !== cue;
    lastCue.current = cue;
    if (!changed || !sound || context?.state !== 'running') return;
    const tone = context.createOscillator();
    const volume = context.createGain();
    volume.gain.setValueAtTime(0.12, context.currentTime);
    volume.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.2);
    tone.frequency.value = 660;
    tone.connect(volume).connect(context.destination);
    tone.start();
    tone.stop(context.currentTime + 0.2);
  }, [cue, sound]);
  useEffect(
    () => () => {
      if (audio.current) void audio.current.close().catch(() => {});
      audio.current = null;
    },
    [],
  );
  function pause() {
    const at = Date.now();
    setNow(at);
    setClock((value) => ({
      accumulated: Math.min(
        limit * 1000,
        value.accumulated +
          (value.startedAt === null ? 0 : Math.max(0, at - value.startedAt)),
      ),
      startedAt: null,
    }));
    return elapsedSeconds(clock.accumulated, clock.startedAt, at, limit);
  }
  const save = useMutation({
    mutationFn: (value: CardioActual) =>
      api<CardioSession>(`/cardio/sessions/${session.id}`, 'PATCH', {
        status: 'completed',
        actual: value,
      }),
    onSuccess: onDone,
  });
  return (
    <section className="panel wellness-panel cardio-runner">
      <header className="cardio-runner-header">
        <div><span className="eyebrow"><Activity size={14}/> SESSÃO EM ANDAMENTO</span><h2>{plan.name}</h2><p className="muted">Ajuste a esteira conforme o intervalo atual.</p></div>
        <div className="cardio-clock"><span>CRONÔMETRO</span><strong className="wellness-clock">{formatTime(seconds)}</strong><small>de {formatTime(limit)}</small></div>
      </header>
      <progress aria-label="Progresso do cardio" max={limit} value={seconds} />
      <div className="cardio-summary"><span><Clock3 size={16}/> {formatTime(limit-seconds)} restantes</span><span>Etapa {index + 1} de {plan.steps.length}</span><strong>{Math.round(seconds/limit*100)}%</strong></div>
      {finished && (
        <p role="status">
          Tempo planejado concluído. Finalize para registrar a sessão.
        </p>
      )}
      <div className="cardio-active-step" aria-live="polite">
        <div className="cardio-active-copy"><span className="pill">INTERVALO ATUAL</span><h3>{step.label}</h3><p>{formatTime(stepRemaining)} restantes nesta etapa</p></div>
        <div className="cardio-metrics"><div><Clock3/><small>DURAÇÃO</small><strong>{formatTime(step.seconds)}</strong></div><div><Mountain/><small>INCLINAÇÃO</small><strong>{step.incline}{unitLabel[plan.inclineUnit]}</strong></div><div><Gauge/><small>VELOCIDADE</small><strong>{step.minSpeed}–{step.maxSpeed}<small> km/h</small></strong></div></div>
      </div>
      <div className="cardio-timeline" aria-label="Etapas do protocolo">
        {plan.steps.map((item, i) => <article key={`${i}-${item.label}`} className={i < index ? 'completed' : i === index ? 'current' : ''}><span className="timeline-marker">{i < index ? <Check size={14}/> : String(i+1).padStart(2,'0')}</span><div><small>{i < index ? 'CONCLUÍDA' : i === index ? 'AGORA' : `PRÓXIMA · ${formatTime(item.seconds)}`}</small><strong>{item.label}</strong><p>{item.incline}{unitLabel[plan.inclineUnit]} · {item.minSpeed}–{item.maxSpeed} km/h</p></div></article>)}
      </div>
      {typeof AudioContext !== 'undefined' && !actual && (
        <label className="wellness-option">
          <input
            type="checkbox"
            checked={sound}
            onChange={(event) => {
              if (!event.target.checked) {
                setSound(false);
                return;
              }
              try {
                const context = audio.current ?? new AudioContext();
                audio.current = context;
                setSound(true);
                void context.resume().catch(() => setSound(false));
              } catch {
                setSound(false);
              }
            }}
          />{' '}
          Som nas transições
        </label>
      )}
      {!actual ? (
        <div className="wellness-actions">
          {clock.startedAt === null ? (
            <button
              className="primary"
              disabled={seconds >= limit}
              onClick={() => {
                const at = Date.now();
                setNow(at);
                setClock((value) => ({ ...value, startedAt: at }));
              }}
            >
              {clock.accumulated ? <><Play size={16}/>Continuar</> : <><Play size={16}/>Iniciar cardio</>}
            </button>
          ) : (
            <button
              className="secondary"
              disabled={seconds >= limit}
              onClick={pause}
            >
              <><Pause size={16}/>Pausar</>
            </button>
          )}
          <button
            className="secondary"
            disabled={seconds < 1}
            onClick={() =>
              setActual({
                seconds: pause(),
                speed: null,
                incline: null,
                inclineUnit: plan.inclineUnit,
                distance: null,
                heartRate: null,
                effort: null,
                notes: '',
              })
            }
          >
            Finalizar
          </button>
        </div>
      ) : (
        <form
          className="wellness-form"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate(actual);
          }}
        >
          <h3>O que você executou</h3>
          <div className="wellness-fields">
            {(
              [
                ['seconds', 'Duração (segundos)', 1, 86400, 1],
                ['speed', 'Velocidade média (km/h)', 0, 60, 'any'],
                ['incline', 'Inclinação média', 0, 100, 'any'],
                ['distance', 'Distância (km)', 0, 500, 'any'],
                ['heartRate', 'Frequência cardíaca média (bpm)', 20, 260, 1],
                ['effort', 'Esforço percebido (1–10)', 1, 10, 1],
              ] as const
            ).map(([key, label, min, max, step]) => (
              <label key={key}>
                {label}
                <input
                  type="number"
                  required={key === 'seconds'}
                  min={min}
                  max={max}
                  step={step}
                  value={actual[key] ?? ''}
                  onChange={(event) =>
                    setActual({
                      ...actual,
                      [key]:
                        event.target.value === ''
                          ? null
                          : Number(event.target.value),
                    })
                  }
                />
              </label>
            ))}
            <label>
              Unidade confirmada da inclinação
              <select
                value={actual.inclineUnit ?? 'unknown'}
                onChange={(event) =>
                  setActual({
                    ...actual,
                    inclineUnit: event.target
                      .value as CardioPlan['inclineUnit'],
                  })
                }
              >
                <option value="unknown">Desconhecida</option>
                <option value="percent">Porcentagem</option>
                <option value="degrees">Graus</option>
              </select>
            </label>
          </div>
          <label>
            Observações
            <textarea
              value={actual.notes}
              maxLength={1000}
              onChange={(event) =>
                setActual({ ...actual, notes: event.target.value })
              }
            />
          </label>
          <div className="wellness-actions">
            <button className="primary" disabled={save.isPending}>
              Registrar sessão
            </button>
            <button
              type="button"
              className="secondary"
              disabled={save.isPending}
              onClick={() => setActual(null)}
            >
              Voltar ao cronômetro
            </button>
          </div>
          <ErrorMessage error={save.error} />
        </form>
      )}
    </section>
  );
}

function ProtocolEditor({
  initial,
  protocolId,
  onDone,
}: {
  initial: CardioPlan;
  protocolId?: string;
  onDone: () => void;
}) {
  const [plan, setPlan] = useState(initial);
  const save = useMutation({
    mutationFn: () =>
      api(
        protocolId ? `/cardio/protocols/${protocolId}` : '/cardio/protocols',
        protocolId ? 'PATCH' : 'POST',
        plan,
      ),
    onSuccess: onDone,
  });
  function reorder(index: number, next: number) {
    const steps = [...plan.steps];
    [steps[index], steps[next]] = [steps[next], steps[index]];
    setPlan({ ...plan, steps });
  }
  return (
    <form
      className="panel wellness-panel wellness-form"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <h2>{protocolId ? 'Editar protocolo' : 'Novo protocolo'}</h2>
      <div className="wellness-fields">
        <label>
          Nome
          <input
            required
            maxLength={120}
            value={plan.name}
            onChange={(event) => setPlan({ ...plan, name: event.target.value })}
          />
        </label>
        <label>
          Equipamento
          <input
            required
            maxLength={120}
            value={plan.equipment}
            onChange={(event) =>
              setPlan({ ...plan, equipment: event.target.value })
            }
          />
        </label>
        <label>
          Unidade confirmada da inclinação
          <select
            value={plan.inclineUnit}
            onChange={(event) =>
              setPlan({
                ...plan,
                inclineUnit: event.target.value as CardioPlan['inclineUnit'],
              })
            }
          >
            <option value="unknown">Desconhecida</option>
            <option value="percent">Porcentagem</option>
            <option value="degrees">Graus</option>
          </select>
        </label>
      </div>
      {plan.steps.map((step, index) => (
        <fieldset key={index} className="wellness-fields">
          <legend>Etapa {index + 1}</legend>
          <label>
            Descrição
            <input
              required
              maxLength={120}
              value={step.label}
              onChange={(event) =>
                setPlan({
                  ...plan,
                  steps: plan.steps.map((item, i) =>
                    i === index ? { ...item, label: event.target.value } : item,
                  ),
                })
              }
            />
          </label>
          {(
            [
              ['seconds', 'Duração (s)', 1, 7200, 1],
              ['incline', 'Inclinação', 0, 100, 'any'],
              ['minSpeed', 'Velocidade mínima (km/h)', 0, 60, 'any'],
              ['maxSpeed', 'Velocidade máxima (km/h)', 0, 60, 'any'],
            ] as const
          ).map(([key, label, min, max, increment]) => (
            <label key={key}>
              {label}
              <input
                required
                type="number"
                min={min}
                max={max}
                step={increment}
                value={step[key]}
                onChange={(event) =>
                  setPlan({
                    ...plan,
                    steps: plan.steps.map((item, i) =>
                      i === index
                        ? { ...item, [key]: Number(event.target.value) }
                        : item,
                    ),
                  })
                }
              />
            </label>
          ))}
          <div className="wellness-actions">
            <button
              type="button"
              className="secondary"
              disabled={index === 0}
              onClick={() => reorder(index, index - 1)}
            >
              Subir
            </button>
            <button
              type="button"
              className="secondary"
              disabled={index === plan.steps.length - 1}
              onClick={() => reorder(index, index + 1)}
            >
              Descer
            </button>
            <button
              type="button"
              className="secondary"
              disabled={plan.steps.length === 1}
              onClick={() =>
                setPlan({
                  ...plan,
                  steps: plan.steps.filter((_, i) => i !== index),
                })
              }
            >
              Excluir etapa
            </button>
          </div>
        </fieldset>
      ))}
      <div className="wellness-actions">
        <button
          type="button"
          className="secondary"
          disabled={plan.steps.length >= 40}
          onClick={() =>
            setPlan({
              ...plan,
              steps: [
                ...plan.steps,
                { ...originalCardio.steps[1], label: 'Nova etapa' },
              ],
            })
          }
        >
          Adicionar etapa
        </button>
        <button className="primary" disabled={save.isPending}>
          Salvar protocolo
        </button>
        <button type="button" className="secondary" onClick={onDone}>
          Fechar editor
        </button>
      </div>
      <ErrorMessage error={save.error} />
    </form>
  );
}

export function CardioPage() {
  const cache = useQueryClient();
  const [params, setParams] = useSearchParams();
  const query = useQuery({
    queryKey: ['cardio'],
    queryFn: ({ signal }) =>
      api<CardioData>('/cardio', 'GET', undefined, { signal }),
    staleTime: 30_000,
  });
  const data = query.data;
  const session = data?.sessions.find((row) => row.id === params.get('sessao'));
  const [editor, setEditor] = useState<{ plan: CardioPlan; id?: string }>();
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  function refresh() {
    void cache.invalidateQueries({ queryKey: ['cardio'] });
    void cache.invalidateQueries({ queryKey: ['workout-cardio'] });
    void cache.invalidateQueries({ queryKey: ['wellness-summary'] });
  }
  const create = useMutation({
    mutationFn: (protocolId: string | null) =>
      api<CardioSession>('/cardio/sessions', 'POST', {
        id: requestId,
        protocolId,
      }),
    onSuccess: (row) => {
      cache.setQueryData<CardioData>(
        ['cardio'],
        (current) =>
          current && {
            ...current,
            sessions: [
              row,
              ...current.sessions.filter((item) => item.id !== row.id),
            ],
          },
      );
      setRequestId(crypto.randomUUID());
      setParams({ sessao: row.id });
      refresh();
    },
  });
  const setDefault = useMutation({
    mutationFn: (id: string | null) => api('/cardio/default', 'POST', { id }),
    onSuccess: refresh,
  });
  const plan = data?.defaultPlan ?? originalCardio;
  const latest = data?.sessions.find((row) => row.status === 'completed');
  return (
    <>
      <PageTitle
        title="Cardio"
        description="Planeje, execute e acompanhe suas sessões."
      />
      <ErrorMessage error={query.error ?? create.error ?? setDefault.error} />
      {query.isPending && <p role="status">Carregando cardio…</p>}
      {session?.status === 'pending' && (
        <CardioRunner
          key={session.id}
          session={session}
          onDone={() => {
            setParams({});
            refresh();
          }}
        />
      )}
      {data && (
        <>
          <section className="panel wellness-panel">
            <h2>{plan.name}</h2>
            <p>
              {plan.equipment} · {formatTime(totalSeconds(plan))} ·{' '}
              {Math.min(...plan.steps.map((step) => step.minSpeed))}–
              {Math.max(...plan.steps.map((step) => step.maxSpeed))} km/h ·
              Inclinação máxima{' '}
              {Math.max(...plan.steps.map((step) => step.incline))} (
              {unitLabel[plan.inclineUnit]})
            </p>
            <p>
              {data.weeklyCount} sessões · {formatTime(data.weeklySeconds)}{' '}
              nesta semana · Última sessão{' '}
              {latest?.date ?? 'ainda sem registro'}
            </p>
            <ol>
              {plan.steps.map((step, index) => {
                const start = plan.steps
                  .slice(0, index)
                  .reduce((sum, item) => sum + item.seconds, 0);
                return (
                  <li key={index}>
                    {formatTime(start)}–{formatTime(start + step.seconds)} ·
                    Inclinação {step.incline} · {step.minSpeed}–{step.maxSpeed}{' '}
                    km/h · {step.label}
                  </li>
                );
              })}
            </ol>
            <div className="wellness-actions">
              <button
                className="primary"
                disabled={create.isPending}
                onClick={() => create.mutate(null)}
              >
                Iniciar protocolo padrão
              </button>
              <button className="secondary" onClick={() => setEditor({ plan })}>
                Criar protocolo personalizado
              </button>
              <button
                className="secondary"
                disabled={setDefault.isPending}
                onClick={() => setDefault.mutate(null)}
              >
                Restaurar protocolo original
              </button>
            </div>
            {data.protocols.map((protocol) => (
              <div key={protocol.id} className="wellness-actions">
                <strong>
                  {protocol.plan.name}
                  {protocol.isDefault ? ' · Padrão' : ''}
                </strong>
                <button
                  className="secondary"
                  onClick={() =>
                    setEditor({ plan: protocol.plan, id: protocol.id })
                  }
                >
                  Editar
                </button>
                <button
                  className="secondary"
                  disabled={protocol.isDefault || setDefault.isPending}
                  onClick={() => setDefault.mutate(protocol.id)}
                >
                  Definir como padrão
                </button>
                <button
                  className="secondary"
                  disabled={create.isPending}
                  onClick={() => create.mutate(protocol.id)}
                >
                  Executar
                </button>
              </div>
            ))}
          </section>
          {editor && (
            <ProtocolEditor
              key={editor.id ?? 'new'}
              initial={editor.plan}
              protocolId={editor.id}
              onDone={() => {
                setEditor(undefined);
                refresh();
              }}
            />
          )}
          <section className="panel wellness-panel">
            <h2>Sessões</h2>
            {!data.sessions.length && (
              <p>Suas sessões de cardio aparecerão aqui.</p>
            )}
            {data.sessions.map((row) => (
              <article key={row.id}>
                <strong>
                  {row.date} · {row.plan.name}
                </strong>
                {row.status === 'pending' ? (
                  <p>
                    <Link to={`/cardio?sessao=${row.id}`}>
                      Retomar cardio pendente
                    </Link>
                  </p>
                ) : row.actual ? (
                  <details>
                    <summary>
                      {formatTime(row.actual.seconds)} executados /{' '}
                      {formatTime(totalSeconds(row.plan))} planejados
                    </summary>
                    <p>
                      Velocidade {row.actual.speed ?? '—'} km/h · Inclinação{' '}
                      {row.actual.incline ?? '—'} (
                      {
                        unitLabel[
                          row.actual.inclineUnit ?? row.plan.inclineUnit
                        ]
                      }
                      ) · Distância {row.actual.distance ?? '—'} km · FC{' '}
                      {row.actual.heartRate ?? '—'} bpm · Esforço{' '}
                      {row.actual.effort ?? '—'}
                    </p>
                    <p>{row.actual.notes}</p>
                    <ul>
                      {row.plan.steps.map((item, index) => (
                        <li key={index}>
                          {formatTime(item.seconds)} · Inclinação {item.incline}{' '}
                          · {item.minSpeed}–{item.maxSpeed} km/h
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : (
                  <p>Cardio pulado</p>
                )}
                {row.workoutId && (
                  <Link to={`/sessao/${row.workoutId}`}>
                    Ver treino associado
                  </Link>
                )}
              </article>
            ))}
          </section>
        </>
      )}
    </>
  );
}
