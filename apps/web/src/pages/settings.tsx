import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Save } from 'lucide-react';
import { useTraining } from '../app/context';
import { api } from '../services/api';
import { ErrorMessage, PageTitle } from '../components/common';
import { WellnessSettings } from '../components/wellness-settings';
export function SettingsPage() {
  const { user, refresh, logout, program, weekNumber, setWeekNumber } = useTraining();
  const cache = useQueryClient();
  const [name, setName] = useState(user.name);
  const [settings, setSettings] = useState({
    theme: user.settings.theme ?? 'dark',
    warmupSets: user.settings.warmupSets ?? 2,
    feederSets: user.settings.feederSets ?? 1,
  });
  const mutation = useMutation({
    mutationFn: () => api('/auth/me', 'PATCH', { name, settings }),
    onSuccess: refresh,
  });
  const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3333';
  const resetWeek = useMutation({
    mutationFn: () => api(`/periodization/${program!.id}/reset`, 'POST'),
    onSuccess: async () => {
      setWeekNumber(1);
      await refresh();
      await cache.invalidateQueries({ queryKey: ['programs'] });
    },
  });
  return (
    <>
      <PageTitle
        eyebrow="DO SEU JEITO"
        title="Configurações"
        description="Ajuste seu perfil e suas preferências de treinamento."
      />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate();
        }}
      >
        <section className="panel settings-panel">
          <h2>Seu perfil</h2>
          <label>
            Nome
            <input
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            Email
            <input disabled value={user.email} />
          </label>
          <label>
            Aparência
            <select
              value={settings.theme}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  theme: e.target.value as 'dark' | 'light',
                })
              }
            >
              <option value="dark">Escuro</option>
              <option value="light">Claro</option>
            </select>
          </label>
        </section>
        <section className="panel settings-panel">
          <h2>Preparação do treino</h2>
          <p className="muted">Sugestões aplicadas ao iniciar novas sessões.</p>
          <label>
            Séries de aquecimento no primeiro exercício
            <input
              type="number"
              min="0"
              max="5"
              value={settings.warmupSets}
              onChange={(e) =>
                setSettings({ ...settings, warmupSets: Number(e.target.value) })
              }
            />
          </label>
          <label>
            Séries de aproximação nos multiarticulares
            <input
              type="number"
              min="0"
              max="3"
              value={settings.feederSets}
              onChange={(e) =>
                setSettings({ ...settings, feederSets: Number(e.target.value) })
              }
            />
          </label>
          <p className="muted">
            Aquecimento: 15–20 reps leves, referência de 20–40% da carga de
            trabalho. Aproximação: 4–6 reps com aumento gradual sem fadiga
            excessiva.
          </p>
          <ErrorMessage error={mutation.error} />
          {mutation.isSuccess && (
            <p className="accent" role="status">
              Preferências salvas.
            </p>
          )}
          <button className="primary" disabled={mutation.isPending}>
            <Save size={17} />
            {mutation.isPending ? 'Salvando…' : 'Salvar preferências'}
          </button>
        </section>
      </form>
      <WellnessSettings />
      {program && (
        <section className="panel settings-panel">
          <h2>Periodização e semanas de treino</h2>
          <p className="muted">
            Semana atual: {weekNumber} de {program.totalWeeks}. Reiniciar
            altera somente sua posição no ciclo; cargas e histórico permanecem.
          </p>
          <ErrorMessage error={resetWeek.error} />
          {resetWeek.isSuccess && (
            <p className="accent" role="status">Ciclo reiniciado na semana 1.</p>
          )}
          <button
            disabled={resetWeek.isPending || weekNumber === 1}
            onClick={() => {
              if (window.confirm('Reiniciar para a semana 1? Somente a posição no ciclo será alterada. Cargas, sessões e histórico serão preservados.')) resetWeek.mutate();
            }}
          >
            <Save size={17} /> Reiniciar progressão das semanas
          </button>
        </section>
      )}
      <section className="panel settings-panel">
        <h2>Sua conta</h2>
        <a
          className="subtle-link"
          href={`${apiUrl}/docs`}
          target="_blank"
          rel="noreferrer"
        >
          Documentação da API <ExternalLink size={16} />
        </a>
        <p className="muted">
          Suas cargas são registradas por você. Nenhuma sugestão altera seus
          resultados automaticamente.
        </p>
        <button onClick={() => void logout()}>Sair da conta</button>
      </section>
    </>
  );
}
