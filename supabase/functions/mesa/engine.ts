import {uniformIndex} from './random.ts';
export type Face = 1|2|3|4|5|6;
export type Die = {id:number; face:Face; lost:boolean};
export type Group = {face:Face; dice:Die[]; level:number};
export type Action = 'reroll'|'free'|'allin';
export type Phase = 'initial'|'improved'|'choose-loss'|'finished';
export type Roll = {id:string; dice:Die[]; bet:boolean; phase:Phase; last:'initial'|Action; message:string};
export const MIN_DICE=2, MAX_DICE=9;
export const NAMES:Record<number,[string,string]>={2:['Básico','Básicos'],3:['Crítico','Críticos'],4:['Extremo','Extremos'],5:['Impossível','Impossíveis'],6:['Jackpot','Jackpots']};
export function uniformD6():Face {
  return (uniformIndex(6)+1) as Face;
}
export function groups(dice:Die[], lost=false):Group[] {
  const counts=new Map<Face,Die[]>();
  for(const d of dice) if(d.lost===lost) {const list=counts.get(d.face)??[];list.push(d);counts.set(d.face,list);}
  return [...counts.entries()].map(([face,dice])=>({face,dice,level:Math.min(dice.length,6)})).sort((a,b)=>b.dice.length-a.dice.length||a.face-b.face);
}
export const successes=(dice:Die[])=>groups(dice).filter(g=>g.level>=2);
export const available=(dice:Die[])=>groups(dice).filter(g=>g.level===1).flatMap(g=>g.dice);
export function strength(dice:Die[]):[number,number] {
  let jackpots=0, conventional=0;
  for(const g of successes(dice)) if(g.level===6) jackpots++; else conventional+=3**(g.level-2);
  return [jackpots,conventional];
}
export function better(next:Die[],previous:Die[]):boolean {
  const [j,s]=strength(next),[p,q]=strength(previous);
  return j>p || (j===p&&s>q);
}
export function start(count:number,bet:boolean,random:()=>Face=uniformD6,id=String(Date.now())):Roll {
  if(!Number.isInteger(count)||count<MIN_DICE||count>MAX_DICE) throw new Error('Reserva inválida');
  return {id,bet,dice:Array.from({length:count},(_,id)=>({id,face:random(),lost:false})),phase:'initial',last:'initial',message:''};
}
export function can(roll:Roll|null,action:Action):boolean {
  if(!roll||available(roll.dice).length===0)return false;
  if(action==='allin')return roll.phase==='improved';
  return roll.phase==='initial'&&(action==='free'||successes(roll.dice).length>0);
}
export function reroll(roll:Roll,action:Action,random:()=>Face=uniformD6):Roll {
  if(!can(roll,action))throw new Error('Etapa indisponível');
  const ids=new Set(available(roll.dice).map(d=>d.id));
  let dice=roll.dice.map(d=>ids.has(d.id)?{...d,face:random()}:d);
  const improved=better(dice,roll.dice);
  let phase:Phase=improved&&action!=='allin'&&available(dice).length>0?'improved':'finished';
  let message=improved?'Resultado melhorado.': 'Nenhuma melhora.';
  if(!improved&&action==='reroll'){phase='choose-loss';message='Escolha um Sucesso para perder.';}
  if(!improved&&action==='free')message='Nenhuma melhora. Seus Sucessos foram preservados.';
  if(!improved&&action==='allin') {const lostIds=new Set(successes(dice).flatMap(g=>g.dice.map(d=>d.id)));dice=dice.map(d=>lostIds.has(d.id)?{...d,lost:true}:d);message='Tudo ou Nada: todos os Sucessos perdidos.';}
  return {...roll,dice,phase,last:action,message};
}
export function lose(roll:Roll,face:Face):Roll {
  if(roll.phase!=='choose-loss'||!successes(roll.dice).some(g=>g.face===face))throw new Error('Escolha inválida');
  return {...roll,dice:roll.dice.map(d=>d.face===face?{...d,lost:true}:d),phase:'finished',message:'Sucesso perdido.'};
}
export const skulls=(roll:Roll)=>roll.bet?roll.dice.filter(d=>d.face===1).length:0;
export function summary(dice:Die[]):string {
  const totals=new Map<number,number>();for(const g of successes(dice))totals.set(g.level,(totals.get(g.level)??0)+1);
  return [...totals].sort((a,b)=>b[0]-a[0]).map(([n,c])=>`${c} ${NAMES[n][c===1?0:1]}`).join(' · ')||'Nenhum Sucesso';
}
export function share(roll:Roll):string {
  const valid=groups(roll.dice).map(g=>g.dice.map(d=>d.face).join(' ')).join(' | ');
  const lost=groups(roll.dice,true).map(g=>g.dice.map(d=>d.face).join(' ')).join(' | ');
  const phase={initial:'Rolagem',reroll:'Rerrolagem',free:'Rerrolagem Gratuita',allin:'Tudo ou Nada'}[roll.last];
  return `MNEMOSYNE • ${roll.dice.length}D6 • ${phase}${roll.bet?' • Aposta':''}\n${summary(roll.dice)}\nDados: ${valid||'—'}${lost?' | Perdidos: '+lost:''}${roll.bet?'\nPerda de Fôlego: '+skulls(roll):''}`;
}
