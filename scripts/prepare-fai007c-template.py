"""Extract the authorized 3420A1114 Word layout without retaining sample measurements.
Run with the bundled Python against a converted, read-only copy of the .doc reference.
"""
import sys, json, re, base64, hashlib, copy
from pathlib import Path
from zipfile import ZipFile
from lxml import etree as E

source=Path(sys.argv[1]); target=Path(sys.argv[2])
W='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
R='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
NS={'w':W,'r':R}; q=lambda tag:'{'+W+'}'+tag
def xml(node): return E.tostring(node,encoding='unicode',with_tail=False)
def text(node): return ''.join(node.xpath('.//w:t/text()',namespaces=NS)).strip()
def cell_template(cell):
    cell=copy.deepcopy(cell)
    p=cell.find(q('p'))
    pp=p.find(q('pPr')) if p is not None else None
    runs=cell.xpath('.//w:r[w:t]',namespaces=NS)
    rp=runs[0].find(q('rPr')) if runs else None
    if rp is not None:
        rp=copy.deepcopy(rp)
        for bad in rp.findall(q('bdr'))+rp.findall(q('color')): rp.remove(bad)
    for child in list(cell):
        if child.tag!=q('tcPr'): cell.remove(child)
    cell.text=None
    markup=xml(cell)
    if markup.endswith('/>'):markup=markup[:-2]+'>{{CONTENT}}</w:tc>'
    else:markup=markup.replace('</w:tc>','{{CONTENT}}</w:tc>')
    return {'cell':markup,'pPr':xml(pp) if pp is not None else '', 'rPr':xml(rp) if rp is not None else ''}
def fill(cell,value):
    t=cell_template(cell)
    p=E.Element(q('p'))
    if t['pPr']:p.append(E.fromstring(t['pPr']))
    run=E.SubElement(p,q('r'))
    if t['rPr']:run.append(E.fromstring(t['rPr']))
    E.SubElement(run,q('t')).text=value
    return E.fromstring(t['cell'].replace('{{CONTENT}}',xml(p)))
def set_cell(row,index,value):
    cells=row.findall(q('tc'))
    if value:
        replacement=fill(cells[index],value)
    else:
        replacement=copy.deepcopy(cells[index])
        # Empty paragraphs contribute to the original row height (notably the Pin Gauge row).
        # Remove sample text/images while preserving each paragraph's formatting and count.
        for paragraph in replacement.findall(q('p')):
            runs=paragraph.findall(q('r'))
            run_properties=copy.deepcopy(runs[0].find(q('rPr'))) if runs and runs[0].find(q('rPr')) is not None else None
            for child in list(paragraph):
                if child.tag!=q('pPr'):paragraph.remove(child)
            if run_properties is not None:
                run=E.SubElement(paragraph,q('r'));run.append(run_properties)
    row.replace(cells[index],replacement)
def table_parts(table):
    clone=copy.deepcopy(table)
    for row in clone.findall(q('tr')):clone.remove(row)
    return xml(clone).replace('</w:tbl>','{{ROWS}}</w:tbl>')
def row_template(row):
    clone=copy.deepcopy(row); cells=clone.findall(q('tc'))
    templates=[cell_template(c) for c in cells]
    for c in cells:clone.remove(c)
    return {'row':xml(clone).replace('</w:tr>','{{CELLS}}</w:tr>'),'cells':templates}
with ZipFile(source) as archive:
    document=E.fromstring(archive.read('word/document.xml'))
    body=document.find(q('body')); tables=body.findall(q('tbl')); assert len(tables)==3
    cover=copy.deepcopy(tables[0]); rows=cover.findall(q('tr'))
    set_cell(rows[1],1,'{{PART}}')
    for index,token in [(1,'{{DRAWING}}'),(3,'{{MOLD}}'),(5,'{{CAVITIES}}')]:set_cell(rows[2],index,token)
    for row in rows[5:]:
        for i in range(len(row.findall(q('tc')))):set_cell(row,i,'')
    set_cell(rows[-1],0,'報告履歷與備註(Report history and notes)')
    def mark_cell(row,index,token,color=None,slash=None):
        cell=row.findall(q('tc'))[index]
        paragraph=cell.find(q('p'))
        if paragraph is None:paragraph=E.SubElement(cell,q('p'))
        run=paragraph.find(q('r'))
        if run is None:run=E.SubElement(paragraph,q('r'))
        if color:
            properties=run.find(q('rPr'))
            if properties is None:properties=E.SubElement(run,q('rPr'))
            for previous in properties.findall(q('color')):properties.remove(previous)
            E.SubElement(properties,q('color')).set(q('val'),color)
        E.SubElement(run,q('t')).text=token
        if slash:
            properties=cell.find(q('tcPr'))
            borders=properties.find(q('tcBorders'))
            if borders is None:borders=E.SubElement(properties,q('tcBorders'))
            borders.text=slash
    def headers(table,count,first,report=False):
        rows=copy.deepcopy(table).findall(q('tr'))[:count]
        set_cell(rows[1],1,'{{PART}}')
        for row in rows[2:4]:
            for i in range(1,len(row.findall(q('tc')))):set_cell(row,i,'')
        if first:
            for index in list(range(5,11))+list(range(12,15)):
                row=rows[index]
                start=2 if index<11 else 1
                for i in range(start,len(row.findall(q('tc')))):set_cell(row,i,'')
        if report:
            for index,key in [(2,'BATCH'),(3,'DATE')]:
                for column in range(5):mark_cell(rows[index],column+1,'{{'+key+'_'+str(column)+'}}')
            if first:
                for index,code in enumerate(['B','C','E','F','M','P'],5):
                    for column in range(5):mark_cell(rows[index],column+2,'{{TOOL_'+code+'_'+str(column)+'}}',slash='{{SLASH_'+code+'_'+str(column)+'}}')
                for index,key in [(12,'TOTAL'),(13,'OK'),(14,'NG')]:
                    for column in range(5):mark_cell(rows[index],column+1,'{{'+key+'_'+str(column)+'}}',color='{{NGCOLOR_'+str(column)+'}}' if key=='NG' else None)
        return [xml(row) for row in rows]
    first_rows=tables[1].findall(q('tr'))
    rest_rows=tables[2].findall(q('tr'))
    assert len(first_rows)==40
    first=[row_template(row) for row in first_rows[16:40]]
    rest=[row_template(row) for row in rest_rows[5:45]]
    # Preserve the original boxed-number character border, rather than a drawn approximation.
    border_run=tables[2].xpath('.//w:r[w:rPr/w:bdr][w:t]',namespaces=NS)[0]
    boxed=xml(border_run.find(q('rPr')))
    elements=list(body); before=elements[:elements.index(tables[0])]
    middle=elements[elements.index(tables[0])+1:elements.index(tables[1])]
    separator=elements[elements.index(tables[1])+1:elements.index(tables[2])]
    sect=body.find(q('sectPr'))
    head=xml(document).split('<w:body>')[0]+'<w:body>'
    result={'source':'3420A1114-T-815-FAI-07.doc','convertedSha256':hashlib.sha256(source.read_bytes()).hexdigest(),
        'firstPageCapacity':6,'continuationCapacity':10,'samplesPerItem':4,
        'documentStart':head,'documentEnd':xml(sect)+'</w:body></w:document>',
        'beforeCover':''.join(xml(n) for n in before),'cover':xml(cover),
        'beforeFirst':''.join(xml(n) for n in middle),'beforeContinuation':''.join(xml(n) for n in separator),
        'firstTable':table_parts(tables[1]),'continuationTable':table_parts(tables[2]),
        'firstHeaders':headers(tables[1],16,True),'continuationHeaders':headers(tables[2],5,False),
        'firstRows':first,'continuationRows':rest,'boxedNumberRPr':boxed}
    report_cover=copy.deepcopy(cover)
    for row in report_cover.findall(q('tr'))[5:]:report_cover.remove(row)
    result.update({
        'reportFirstHeaders':headers(tables[1],16,True,True),
        'reportContinuationHeaders':headers(tables[2],5,False,True),
        'reportCover':xml(report_cover).replace('</w:tbl>','{{HISTORY_ROWS}}{{NOTES_ROW}}</w:tbl>'),
        'historyRows':[row_template(row) for row in cover.findall(q('tr'))[5:-1]],
        'notesRow':row_template(cover.findall(q('tr'))[-1]),
        'extraToolRow':row_template(tables[1].findall(q('tr'))[5]),
    })
    # Keep only the original logo and formatting resources. Sample signatures and dimensional pictures are excluded.
    relns={'p':'http://schemas.openxmlformats.org/package/2006/relationships'}
    rels=E.fromstring(archive.read('word/_rels/document.xml.rels'))
    referenced=set(re.findall(r'r:(?:id|embed)="([^"]+)"',json.dumps(result)))
    # JSON escapes quotes; scan actual fragments as well.
    referenced=set(re.findall(r'r:(?:id|embed)="([^"]+)"',''.join(str(v) for v in result.values())))
    keep=set()
    for rel in list(rels):
        if rel.get('Type').endswith('/image') and rel.get('Id') not in referenced:rels.remove(rel);continue
        assert rel.get('TargetMode')!='External'
        keep.add('word/'+rel.get('Target'))
    for name in list(keep):
        if name.endswith('.xml'):
            related=str(Path(name).parent/'_rels'/(Path(name).name+'.rels')).replace('\\','/')
            if related in archive.namelist():keep.add(related)
    types=E.fromstring(archive.read('[Content_Types].xml'))
    for entry in list(types):
        if entry.tag.endswith('Override') and entry.get('PartName','').lstrip('/') not in keep|{'word/document.xml'}:types.remove(entry)
    root_rels='<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
    parts={name:archive.read(name) for name in keep}
    settings=E.fromstring(parts['word/settings.xml'])
    update=settings.find(q('updateFields'))
    if update is None:update=E.SubElement(settings,q('updateFields'))
    update.set(q('val'),'true')
    parts['word/settings.xml']=E.tostring(settings,encoding='UTF-8',xml_declaration=True)
    parts['[Content_Types].xml']=E.tostring(types,xml_declaration=True,encoding='UTF-8')
    parts['_rels/.rels']=root_rels.encode()
    parts['word/_rels/document.xml.rels']=E.tostring(rels,xml_declaration=True,encoding='UTF-8')
    result['parts']={name:base64.b64encode(data).decode() for name,data in sorted(parts.items())}
    # Fragment serializers repeat inherited namespace declarations. The document root already defines them.
    inherited=set(document.nsmap)-{None}
    def compact(value):
        if isinstance(value,str):
            return re.sub(r'\s+xmlns:([A-Za-z0-9_]+)="[^"]+"',lambda match:'' if match.group(1) in inherited else match.group(0),value)
        if isinstance(value,list):return [compact(item) for item in value]
        if isinstance(value,dict):return {key:compact(item) for key,item in value.items()}
        return value
    for key in list(result):
        if key not in ['documentStart','parts']:result[key]=compact(result[key])
    target.parent.mkdir(parents=True,exist_ok=True)
    target.write_text(json.dumps(result,ensure_ascii=False,separators=(',',':')),encoding='utf8')
    print(json.dumps({'output':str(target),'bytes':target.stat().st_size,'parts':list(parts),'imageIds':sorted(referenced)},ensure_ascii=True))
