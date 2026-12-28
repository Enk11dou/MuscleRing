/** Interpret stored calendar dates without device timezone conversion. */
export function statisticDate(date:string,today:string,weekStartsOn:0|1):string {
 const time=(d:string)=>Date.parse(d+'T12:00:00Z');
 const value=new Date(time(date)),now=new Date(time(today));
 const weekday=['日','一','二','三','四','五','六'][value.getUTCDay()];
 const start=time(today)-((now.getUTCDay()-weekStartsOn+7)%7)*86400000;
 const previous=time(date)>=start-7*86400000&&time(date)<start;
 return `${date.slice(0,4)===today.slice(0,4)?'':value.getUTCFullYear()+'年'}${value.getUTCMonth()+1}月${value.getUTCDate()}日 · ${previous?'上周':'周'}${weekday}`;
}
