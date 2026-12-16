// The parent owns the chart run. Project only its visible geometry, never change the viewport.
type Mark={id:string;type:string;points:{time:number;price:number}[];label:string;color:string;lineStyle?:string;lineWidth?:number;lineExtent?:string;pointLabels?:string[]};
type View={xOf:(ms:number,w:number)=>number;yOf:(price:number,h:number)=>number};
export class DrawingLayer {
  key=''; run=''; selected=''; marks:Mark[]=[];
  hits:{id:string;x:number;y:number;w:number}[]=[];
  segments:{id:string;x:number;y:number;dx:number;dy:number}[]=[];
  hit(x:number,y:number){
    const tag=this.hits.find(r=>x>=r.x&&x<=r.x+r.w&&y>=r.y&&y<=r.y+17);if(tag)return tag;
    let distance=25,nearest:typeof this.segments[number]|undefined;
    for(const line of this.segments){const a=x-line.x,b=y-line.y,{dx,dy}=line;
      const t=Math.min(1,Math.max(0,(a*dx+b*dy)/(dx*dx+dy*dy||1)));
      const d=(a-t*dx)**2+(b-t*dy)**2;if(d<distance){nearest=line;distance=d}
    }return nearest;
  }
  draw(c:CanvasRenderingContext2D,v:View,w:number,h:number){
    if(w<60||h<24)return;
    c.save();c.beginPath();c.rect(0,0,w,h);c.clip();c.textAlign='left';c.textBaseline='middle';c.font='600 11px system-ui';
    for(const m of this.marks){
      const points=m.points.map(p=>({x:v.xOf(p.time*1000,w),y:v.yOf(p.price,h)}));
      const a=points[0],b=points[1]??a;
      if(!a||!b||points.some(p=>!Number.isFinite(p.x+p.y)))continue;
      const segment=(x:number,y:number,x2:number,y2:number)=>{this.segments.push({id:m.id,x,y,dx:x2-x,dy:y2-y})};
      const active=this.selected===m.id;
      c.save();c.strokeStyle=c.fillStyle=m.color||'#67adff';c.lineWidth=(m.lineWidth||1.5)+(active?2:0);
      c.setLineDash(m.lineStyle==='solid'?[]:[6,3]);c.beginPath();
      if(m.type==='horizontal'){segment(0,a.y,w,a.y);c.moveTo(0,a.y);c.lineTo(w,a.y)}
      else if(m.type==='rectangle'){
        segment(a.x,a.y,b.x,a.y);segment(b.x,a.y,b.x,b.y);segment(b.x,b.y,a.x,b.y);segment(a.x,b.y,a.x,a.y);
        c.globalAlpha=active?.28:.12;c.fillRect(a.x,a.y,b.x-a.x,b.y-a.y);c.globalAlpha=1;c.rect(a.x,a.y,b.x-a.x,b.y-a.y);
      }else if(m.type==='trend'&&b.x>a.x&&m.lineExtent&&m.lineExtent!=='segment'){
        const slope=(b.y-a.y)/(b.x-a.x),x=m.lineExtent==='infinite'?0:a.x;
        segment(x,a.y+(x-a.x)*slope,Math.max(w,b.x),a.y+(Math.max(w,b.x)-a.x)*slope);c.moveTo(x,a.y+(x-a.x)*slope);c.lineTo(Math.max(w,b.x),a.y+(Math.max(w,b.x)-a.x)*slope);
      }else{
        c.moveTo(a.x,a.y);let prev=a;for(const p of points.slice(1)){segment(prev.x,prev.y,p.x,p.y);c.lineTo(p.x,p.y);prev=p}
        if(m.type==='arrow'){const angle=Math.atan2(b.y-a.y,b.x-a.x);for(const d of [-.48,.48]){c.moveTo(b.x,b.y);c.lineTo(b.x-10*Math.cos(angle+d),b.y-10*Math.sin(angle+d))}}
      }
      c.stroke();m.pointLabels?.forEach((s,i)=>{const p=points[i];if(p)c.fillText(s,p.x,p.y-10)});
      const label='AI · '+m.label, width=Math.min(w-10,180,c.measureText(label).width+12);
      const x=Math.max(4,Math.min(w-width-4,m.type==='horizontal'?6:a.x));let y=a.y-20;
      if(a.y>=0&&a.y<=h&&(m.type==='horizontal'||(a.x>=0&&a.x<=w)||(b.x>=0&&b.x<=w))){
        y=Math.max(2,y);while(y<h-18&&this.hits.some(r=>Math.abs(y-r.y)<18&&x<r.x+r.w&&x+width>r.x))y+=18;
        if(y<h-17){this.hits.push({id:m.id,x,y,w:width});c.fillStyle=active?'#165dc5':'#17263e';c.fillRect(x,y,width,17);c.fillStyle='#f1f6ff';c.fillText(label,x+6,y+9,width-12)}
      }
      c.restore();
    }
    c.restore();
  }
}
