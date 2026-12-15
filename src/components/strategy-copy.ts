import {getLanguage} from '../language';
import type {StrategyTemplate} from '../../shared/strategy-templates';
export function templateCopy(row:StrategyTemplate){
  const long=row.spec.direction==='long';
  const english:Record<string,[string,string]>={
    'ema-cross':['EMA 20 / 50 crossover','Enter on a new crossover. Exit on the opposite crossover.'],
    'sma-cross':['SMA 50 / 200 crossover','Crossovers require at least 201 closed bars.'],
    'rsi-reversion':[long?'RSI oversold':'RSI overbought','RSI thresholds alone do not confirm a reversal.'],
    'donchian':['20-bar range break','Entry and exit ranges exclude the current bar.'],
    'volume-breakout':['Volume breakout','The breakout and volume conditions must hold on the same closed bar.'],
    'trend-reentry':['Trend re-entry','Use EMA alignment to filter entries. Exit on a reverse cross of EMA 20.'],
  };
  const copy=english[row.id.replace(/-(long|short)$/,'')];
  return getLanguage()==='en'&&copy?{name:`${copy[0]} · ${long?'Long':'Short'}`,description:copy[1]}:row;
}
