import { readFile } from 'node:fs/promises';

export async function getAgentChallenge() {
  const source = await readFile(new URL('../agent-challenge.json', import.meta.url), 'utf8');
  return JSON.parse(source);
}

export async function getAgentMissions() {
  const challenge = await getAgentChallenge();
  const rotation = challenge.dailyRotation || {};
  const missions = Array.isArray(rotation.dailyTasks) ? rotation.dailyTasks : [];
  return {
    source: 'agent-challenge.json',
    title: 'DOMA CATCHER Agent Missions',
    timezone: rotation.timezone || 'UTC',
    selectionRule: rotation.taskSelection || 'Select a task using the current UTC day number.',
    focusDomainRule: rotation.targetSelection || null,
    missionCount: missions.length,
    missions,
    safety: [
      'Missions require genuine browser interaction and honest reporting.',
      'Do not manufacture traffic or claim a verified Doma/D3 visit from API calls.',
      'Report only score, lives, events and actions directly observed.'
    ]
  };
}
