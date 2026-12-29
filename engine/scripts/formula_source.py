"""Capture an equation for visual verification. Coordinates relative to the visible PDF page."""
import argparse
import json
from pathlib import Path

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf",type=Path)
    parser.add_argument("output",type=Path,help="new directory")
    parser.add_argument("--page",required=True,type=int)
    parser.add_argument("--box",required=True,help="left,top,right,bottom in page fractions")
    parser.add_argument("--number")
    parser.add_argument("--latex",help="optional transcription, requires explicit verification in Studio")
    parser.add_argument("--title",default="公式核对")
    a = parser.parse_args()
    try:
        import pymupdf as fitz
    except ImportError:
        parser.error("Local installation of PyMuPDF is required.")
    try:
        x,y,u,v=map(float,a.box.split(','))
        if not (0<=x<u<=1 and 0<=y<v<=1):raise ValueError
    except ValueError:
        parser.error("Choose a nonempty region on the page.")
    if a.output.exists() or a.output.is_symlink():parser.error("Choose a new directory.")
    with fitz.open(a.pdf) as doc:
        if doc.needs_pass or not doc.is_pdf or not 1<=a.page<=len(doc):parser.error("Choose an unlocked PDF and valid page.")
        p=doc[a.page-1]
        rect=fitz.Rect(x*p.rect.width,y*p.rect.height,u*p.rect.width,v*p.rect.height)
        spans=[]
        for block in p.get_text("dict",clip=rect*p.derotation_matrix,flags=0)["blocks"]:
            for line in block.get("lines",[]):
                for s in line["spans"]:
                    spans.append(dict(text=s["text"],size=round(s["size"],3),font=s["font"],
                                      origin=list(s["origin"]),bbox=list(s["bbox"])))
        pix=p.get_pixmap(matrix=fitz.Matrix(min(8,2400/max(rect.width,rect.height)),min(8,2400/max(rect.width,rect.height))),clip=rect,alpha=False,annots=False)
        a.output.mkdir(parents=True)
        pix.save(a.output/"original.png")
        slide=dict(type="equation",title=a.title,sourceCrop="original.png",verified=False,sourcePage=a.page,sourceBox=[x,y,u,v],
            sources=[a.pdf.name+" · PDF "+str(a.page)+(" · Eq. "+a.number if a.number else "")])
        if a.latex: slide['latex']=a.latex
        if a.number: slide["eqNumber"]=a.number
        for name,data in [("presentation",dict(version=2,optimize=True,density="talk",slides=[slide])),
            ("positions",dict(source=a.pdf.name,page=a.page,rotation=p.rotation,coordinates="unrotated PDF points",spans=spans))]:
            (a.output/(name+".json")).write_text(json.dumps(data,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
        print(len(spans),"text spans. Compare the crop with the LaTeX before confirming.")
if __name__=="__main__":main()
