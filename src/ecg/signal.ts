import type { EcgRecord } from '../medical/schemas';

export interface DecodedSignal {
  sampleRateHz: number;
  nSamples: number;
  leads: string[];
  physicalByLead: Float64Array[];
}

export function decodeSignal(buffer: ArrayBuffer, record: EcgRecord): DecodedSignal {
  const { n_samples: nSamples, n_leads: nLeads, leads, calibration, sampling_frequency_hz: fs } = record;
  if (leads.length !== nLeads) throw new Error('Число отведений в метаданных не совпадает с n_leads');
  if (calibration.gain_per_mv.length !== nLeads || calibration.baseline.length !== nLeads) {
    throw new Error('Калибровка не соответствует числу отведений');
  }
  const expectedBytes = nSamples * nLeads * 2;
  if (buffer.byteLength !== expectedBytes) {
    throw new Error(`Размер бинарного сигнала ${buffer.byteLength} не равен ожидаемому ${expectedBytes}`);
  }
  const gains = calibration.gain_per_mv;
  const baselines = calibration.baseline;
  for (let j = 0; j < nLeads; j++) {
    if (!Number.isFinite(gains[j]) || gains[j] <= 0 || !Number.isFinite(baselines[j])) {
      throw new Error(`Некорректная калибровка отведения ${leads[j]}`);
    }
  }
  const physicalByLead = Array.from({ length: nLeads }, () => new Float64Array(nSamples));
  const view = new DataView(buffer);
  let offset = 0;
  for (let i = 0; i < nSamples; i++) {
    for (let j = 0; j < nLeads; j++) {
      const raw = view.getInt16(offset, true);
      offset += 2;
      const mv = (raw - baselines[j]) / gains[j];
      if (!Number.isFinite(mv)) throw new Error('Обнаружено нечисловое значение сигнала (NaN/Infinity)');
      physicalByLead[j][i] = mv;
    }
  }
  return { sampleRateHz: fs, nSamples, leads, physicalByLead };
}

export function visibleSampleRange(
  viewStartMs: number,
  viewEndMs: number,
  sampleRateHz: number,
  nSamples: number,
): { start: number; end: number } {
  const start = Math.max(0, Math.floor((viewStartMs / 1000) * sampleRateHz));
  const end = Math.min(nSamples, Math.ceil((viewEndMs / 1000) * sampleRateHz));
  return { start, end };
}

export interface MinMaxEnvelope {
  mins: Float64Array;
  maxs: Float64Array;
}

export function decimateMinMax(
  samples: Float64Array,
  startSample: number,
  endSample: number,
  columns: number,
): MinMaxEnvelope {
  if (columns <= 0) throw new Error('columns must be positive');
  const start = Math.max(0, Math.min(samples.length, startSample));
  const end = Math.max(start, Math.min(samples.length, endSample));
  const mins = new Float64Array(columns);
  const maxs = new Float64Array(columns);
  mins.fill(Infinity);
  maxs.fill(-Infinity);
  const span = end - start;
  if (span === 0) {
    mins.fill(0);
    maxs.fill(0);
    return { mins, maxs };
  }
  for (let c = 0; c < columns; c++) {
    const a = start + Math.floor((c * span) / columns);
    const b = start + Math.floor(((c + 1) * span) / columns);
    const stop = Math.max(a + 1, b);
    let mn = Infinity;
    let mx = -Infinity;
    for (let i = a; i < stop && i < end; i++) {
      const v = samples[i];
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    if (!Number.isFinite(mn)) {
      const v = samples[Math.min(end - 1, a)];
      mn = v;
      mx = v;
    }
    mins[c] = mn;
    maxs[c] = mx;
  }
  return { mins, maxs };
}

export function signalSampleToTimeMs(sample: number, sampleRateHz: number): number {
  return (sample * 1000) / sampleRateHz;
}

/** Median voltage of every channel (from at most about 2000 evenly spaced samples). */
export function medianByLead(signal: DecodedSignal): number[] {
  return signal.physicalByLead.map((samples) => {
    const step = Math.max(1, Math.floor(samples.length / 2000));
    const sampled: number[] = [];
    for (let i = 0; i < samples.length; i += step) sampled.push(samples[i]);
    sampled.sort((a, b) => a - b);
    return sampled[Math.floor(sampled.length / 2)] ?? 0;
  });
}
