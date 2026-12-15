import {PriceScaleMode,type IPriceLine,type ISeriesApi} from 'lightweight-charts';
import {chartTickPrice,type chartPriceFormat} from '../shared/price-format';

export type NarrowPriceAxis = {prices:number[];lines:IPriceLine[]};

/** Native axis labels for ranges below lightweight-charts 5.2's 1e-14 tick-span epsilon. */
export function refreshNarrowPriceAxis(series:ISeriesApi<'Candlestick'>,height:number,
  format:ReturnType<typeof chartPriceFormat>,mode:PriceScaleMode,dark:boolean,current:NarrowPriceAxis):NarrowPriceAxis {
  const upper=series.coordinateToPrice(30),lower=series.coordinateToPrice(height-18);
  const narrow=mode===PriceScaleMode.Normal && upper!==null && lower!==null && Number.isFinite(upper) && Number.isFinite(lower)
    && Math.abs(upper-lower)>0 && Math.abs(upper-lower)<1e-14;
  const prices=narrow?[...new Set([.18,.43,.68,.9].flatMap(fraction=>{
    const value=series.coordinateToPrice(height*fraction);
    if(value===null||!Number.isFinite(value))return [];
    const price=chartTickPrice(value,format.minMove),y=series.priceToCoordinate(price);
    return y!==null&&y>30&&y<height-18?[price]:[];
  }))]:[];
  if(prices.length===current.prices.length&&prices.every((price,index)=>price===current.prices[index]))return current;
  for(const line of current.lines)series.removePriceLine(line);
  return {prices,lines:prices.map(price=>series.createPriceLine({price,lineVisible:false,axisLabelVisible:true,title:'',
    color:'#8290a3',axisLabelColor:dark?'#131922':'#ffffff',axisLabelTextColor:'#8290a3'}))};
}
