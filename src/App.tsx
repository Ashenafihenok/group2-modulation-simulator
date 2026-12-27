import React, { useEffect, useRef, useState } from 'react';
import { ModulationId } from './lib/modulations';
import { normalizeSeed } from './lib/math';
import { SimulationResult } from './lib/simulation';
import { simWorkerClient } from './lib/workerClient';
import { LinkLabView } from './components/LinkLabView';
import { CompareCostView } from './components/CompareCostView';
import { ValidationView } from './components/ValidationView';
import { Group2MissionView } from './components/Group2MissionView';

type ActiveTab = 'lab' | 'compare' | 'validation' | 'group2';

const NAV_TABS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'lab', label: 'Link Lab' },
  { id: 'compare', label: 'Compare & Cost' },
  { id: 'validation', label: 'Validation' },
  { id: 'group2', label: 'Group 2: BPSK vs 8-PSK' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('lab');

  // Shared Link Lab parameters
  const [modId, setModId] = useState<ModulationId>('QPSK');
  const [ebn0Db, setEbn0Db] = useState<number>(6);
  const [numBitsInput, setNumBitsInput] = useState<number>(1e5);
  const [rbKbps, setRbKbps] = useState<number>(240);
  const [alpha, setAlpha] = useState<number>(0.25);
  const [seedText, setSeedText] = useState<string>('2026');

  // Active simulation state
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [running, setRunning] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(0);

  const initialRunRef = useRef(false);

  const runLinkSimulation = async (
    overrideMod?: ModulationId,
    overrideDb?: number,
    overrideBits?: number,
    overrideSeed?: string
  ) => {
    const targetMod = overrideMod ?? modId;
    const targetDb = overrideDb ?? ebn0Db;
    const targetBits = overrideBits ?? numBitsInput;
    const targetSeed = normalizeSeed(overrideSeed ?? seedText);

    setRunning(true);
    setProgress(0);
    try {
      const res = await simWorkerClient.runSingle(
        {
          modId: targetMod,
          ebn0Db: targetDb,
          numBits: targetBits,
          seed: targetSeed,
          maxScatterPoints: 5000,
          traceCount: 20,
        },
        (frac) => setProgress(frac)
      );
      setResult(res);
    } finally {
      setRunning(false);
      setProgress(1);
    }
  };

  // Run initial live Monte Carlo simulation on boot so the lab opens with real data
  useEffect(() => {
    if (initialRunRef.current) return;
    initialRunRef.current = true;
    void runLinkSimulation(modId, ebn0Db, numBitsInput, seedText);
  }, []);

  const handlePrimaryAction = () => {
    if (activeTab !== 'lab') {
      setActiveTab('lab');
      return;
    }
    void runLinkSimulation();
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar: Clean 3-zone contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Single text wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('lab')}
            className="text-base sm:text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Digital Modulation Lab
          </button>

          {/* Zone 2: Concise single-line navigation tabs */}
          <nav
            aria-label="Primary lab views"
            className="hidden md:flex items-center gap-6 overflow-x-auto"
            role="tablist"
          >
            {NAV_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`py-4 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-blue-700 text-blue-700'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handlePrimaryAction}
              disabled={running && activeTab === 'lab'}
              className="px-4 py-2 text-xs sm:text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {activeTab === 'lab' ? (running ? 'Running...' : 'Run Link') : 'Open Link Lab'}
            </button>
          </div>
        </div>

        {/* Mobile tab rail */}
        <nav
          aria-label="Mobile lab views"
          className="md:hidden border-t border-slate-200 px-3 flex items-center gap-1 overflow-x-auto"
          role="tablist"
        >
          {NAV_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-blue-700 text-blue-700'
                    : 'border-transparent text-slate-600'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1400px] w-full mx-auto px-4 sm:px-6 py-6">
        {activeTab === 'lab' ? (
          <LinkLabView
            modId={modId}
            onModIdChange={(id) => {
              setModId(id);
              void runLinkSimulation(id, ebn0Db, numBitsInput, seedText);
            }}
            ebn0Db={ebn0Db}
            onEbn0DbChange={setEbn0Db}
            numBitsInput={numBitsInput}
            onNumBitsInputChange={setNumBitsInput}
            rbKbps={rbKbps}
            onRbKbpsChange={setRbKbps}
            alpha={alpha}
            onAlphaChange={setAlpha}
            seedText={seedText}
            onSeedTextChange={setSeedText}
            result={result}
            running={running}
            progress={progress}
            onRun={() => void runLinkSimulation()}
          />
        ) : null}

        {activeTab === 'compare' ? (
          <CompareCostView
            defaultRbKbps={rbKbps}
            defaultAlpha={alpha}
            seed={normalizeSeed(seedText)}
          />
        ) : null}

        {activeTab === 'validation' ? (
          <ValidationView
            defaultModId={modId}
            seed={normalizeSeed(seedText)}
          />
        ) : null}

        {activeTab === 'group2' ? (
          <Group2MissionView
            defaultRbKbps={rbKbps}
            defaultAlpha={alpha}
            defaultSeedText={seedText}
          />
        ) : null}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white mt-8">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4 flex-wrap text-xs text-slate-500">
          <span>Digital Modulation Lab — Real Monte Carlo AWGN simulation (Gray mapping, Es = 1)</span>
          <span>Uncoded coherent detection · Idealized root-raised-cosine bandwidth model</span>
        </div>
      </footer>
    </div>
  );
}
