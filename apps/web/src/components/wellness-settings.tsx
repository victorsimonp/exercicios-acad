import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Goals, Profile } from '@ht/shared/wellness';
import { api } from '../services/api';
import { ErrorMessage } from './common';

type Settings = { profile: Profile; goals: Goals };
function PhysicalSettings({ initial }: { initial: Settings }) {
  const [values, setValues] = useState(initial);
  const cache = useQueryClient();
  const save = useMutation({
    mutationFn: () => api<Settings>('/wellness/settings', 'PATCH', values),
    onSuccess: (data) => {
      cache.setQueryData(['wellness-settings'], data);
      void cache.invalidateQueries({ queryKey: ['wellness-summary'] });
    },
  });
  return (
    <form
      className="panel wellness-panel wellness-form"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <h2>Perfil físico</h2>
      <p className="muted">
        O peso entra nas estimativas de gasto. Altura e idade contextualizam seu
        perfil. Objetivo e preferências registram suas escolhas de treino. Todos
        os campos são opcionais.
      </p>
      <div className="wellness-fields">
        {(
          [
            ['weight', 'Peso (kg)', 700, 'any'],
            ['height', 'Altura (cm)', 300, 'any'],
            ['age', 'Idade (anos)', 130, 1],
          ] as const
        ).map(([key, label, max, step]) => (
          <label key={key}>
            {label}
            <input
              type="number"
              min={key === 'age' ? 1 : 0.01}
              max={max}
              step={step}
              value={values.profile[key] ?? ''}
              onChange={(event) =>
                setValues({
                  ...values,
                  profile: {
                    ...values.profile,
                    [key]: event.target.value
                      ? Number(event.target.value)
                      : undefined,
                  },
                })
              }
            />
          </label>
        ))}
        {(
          [
            ['objective', 'Objetivo de treinamento'],
            ['cardioPreference', 'Preferências de cardio'],
          ] as const
        ).map(([key, label]) => (
          <label key={key}>
            {label}
            <input
              maxLength={500}
              value={values.profile[key] ?? ''}
              onChange={(event) =>
                setValues({
                  ...values,
                  profile: { ...values.profile, [key]: event.target.value },
                })
              }
            />
          </label>
        ))}
      </div>
      <h3>Metas pessoais</h3>
      <p className="muted">
        Os valores escolhidos servem como referências para o seu registro
        diário.
      </p>
      <div className="wellness-fields">
        {(
          [
            ['calories', 'Energia (kcal)', 20000],
            ['protein', 'Proteínas (g)', 2000],
            ['carbs', 'Carboidratos (g)', 5000],
            ['fat', 'Gorduras (g)', 2000],
            ['water', 'Água (ml)', 20000],
          ] as const
        ).map(([key, label, max]) => (
          <label key={key}>
            {label}
            <input
              type="number"
              min={key === 'water' ? 1 : 0.01}
              max={max}
              step={key === 'water' ? 1 : 'any'}
              value={values.goals[key] ?? ''}
              onChange={(event) =>
                setValues({
                  ...values,
                  goals: {
                    ...values.goals,
                    [key]: event.target.value
                      ? Number(event.target.value)
                      : undefined,
                  },
                })
              }
            />
          </label>
        ))}
      </div>
      <button className="primary" disabled={save.isPending}>
        Salvar perfil e metas
      </button>
      <ErrorMessage error={save.error} />
      {save.isSuccess && <p role="status">Perfil e metas salvos.</p>}
    </form>
  );
}
export function WellnessSettings() {
  const cache = useQueryClient();
  const [key, setKey] = useState('');
  const settings = useQuery({
    queryKey: ['wellness-settings'],
    queryFn: () => api<Settings>('/wellness/settings'),
  });
  const provider = useQuery({
    queryKey: ['groq-settings'],
    queryFn: () => api<{ configured: boolean }>('/ai/groq'),
  });
  const test = useMutation({
    mutationFn: () => api<{ model: string }>('/ai/groq/test', 'POST'),
  });
  const credential = useMutation({
    mutationFn: (method: 'PATCH' | 'DELETE') => {
      const value = key;
      setKey('');
      return api<{ configured: boolean }>(
        '/ai/groq',
        method,
        method === 'PATCH' ? { key: value } : undefined,
      );
    },
    onSuccess: (result) => {
      cache.setQueryData(['groq-settings'], result);
      test.reset();
    },
  });
  const busy = credential.isPending || test.isPending;
  return (
    <>
      {settings.data && <PhysicalSettings initial={settings.data} />}
      {settings.isPending && <p role="status">Carregando perfil físico…</p>}
      <ErrorMessage error={settings.error} />
      <form
        className="panel wellness-panel wellness-form"
        onSubmit={(event) => {
          event.preventDefault();
          credential.mutate('PATCH');
        }}
      >
        <h2>Inteligência Artificial</h2>
        <p>
          Chave Groq ·{' '}
          {provider.data
            ? provider.data.configured
              ? 'cadastrada'
              : 'a cadastrar'
            : 'status indisponível'}
        </p>
        <label>
          Chave de API Groq
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={key}
            onChange={(event) => setKey(event.target.value)}
            required
            maxLength={244}
          />
        </label>
        <div className="wellness-actions">
          <button className="primary" disabled={busy || !key.trim()}>
            {provider.data?.configured ? 'Atualizar chave' : 'Cadastrar chave'}
          </button>
          <button
            type="button"
            className="secondary"
            disabled={busy || !provider.data?.configured}
            onClick={() => test.mutate()}
          >
            Testar conexão
          </button>
          <button
            type="button"
            className="secondary"
            disabled={busy || !provider.data?.configured}
            onClick={() => credential.mutate('DELETE')}
          >
            Remover chave
          </button>
        </div>
        {test.data && <p role="status">Conexão válida · {test.data.model}</p>}
        <ErrorMessage
          error={credential.error ?? test.error ?? provider.error}
        />
      </form>
    </>
  );
}
