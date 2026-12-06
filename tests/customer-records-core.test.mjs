import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCustomerRecord,buildColorLogoRecord,buildCustomerRecordInfo,exportCustomerWorkbook,formatCustomerConfirmationTime,CUSTOMER_RECORD_COLUMNS} from '../web/customer-records-core.js';

test('colour history keeps products of one unchanged customer order independent',()=>{
  const options={at:'2026-12-06T03:04:05Z',filename:'店名.png',fileCount:1},base={id:'order-1',revision:8,confirmed:null};
  const first=buildColorLogoRecord({...base,activeCustomerProductId:'spoon'},undefined,options);
  const second=buildColorLogoRecord({...base,activeCustomerProductId:'bowl'},undefined,options);
  assert.notEqual(first.id,second.id);assert.equal(first.customerProductId,'spoon');assert.equal(second.customerProductId,'bowl');
  assert.equal(buildColorLogoRecord(base,undefined,options).id,'color-logo:order-1:8');
  assert.throws(()=>buildColorLogoRecord({...base,activeCustomerProductId:'../invalid'},undefined,options),/产品编号无效/);
});

function project(overrides={}) {
  return {id:'project-001',revision:8,confirmed:{revision:8,at:'2026-12-01T02:03:04.000Z'},customerName:'测试客户',orderNo:'0005127630122073211840',productId:'white-bowl',note:'绿色LOGO\n白盘不发货',orderDetails:'收货人：张**\n电话：1*********6-1234\n地址：测试省测试市 ***\n商品编号：TEST-001\nSKU：白色9英寸\n数量：21件',objects:[{id:'logo-1',logoSource:'image',logoName:'门店LOGO.png',logoData:'data:image/png;base64,secret',placement:{widthMm:30}},{id:'logo-2',logoSource:'text',textLogo:{content:'示例餐厅\n欢迎光临'},logoData:'data:image/png;base64,othersecret'}],...overrides};
}
const product={id:'white-bowl',name:'九英寸白碗',sku:'BOWL-9',viewLabel:'正面',image:'data:image/png;base64,fullproduct'};
function unzipStored(bytes) {
  const files=new Map();let offset=0;
  const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),decoder=new TextDecoder();
  while(data.getUint32(offset,true)===0x04034b50){
    assert.equal(data.getUint16(offset+8,true),0);
    const size=data.getUint32(offset+18,true),nameLength=data.getUint16(offset+26,true),extraLength=data.getUint16(offset+28,true),start=offset+30+nameLength+extraLength;
    const name=decoder.decode(bytes.subarray(offset+30,offset+30+nameLength));files.set(name,decoder.decode(bytes.subarray(start,start+size)));offset=start+size;
  }
  assert.equal(data.getUint32(offset,true),0x02014b50);assert.equal(data.getUint32(bytes.length-22,true),0x06054b50);assert.equal(data.getUint16(bytes.length-12,true),files.size);
  return files;
}

test('only an actually confirmed current project version can enter customer records',()=>{
  for(const value of [null,project({confirmed:null}),project({confirmed:{revision:7,at:'2026-12-01'}}),project({revision:0}),project({revision:NaN}),project({id:''})])assert.throws(()=>buildCustomerRecord(value,product),/确认/);
  for(const at of ['',null,'invalid'])assert.throws(()=>buildCustomerRecord(project({confirmed:{revision:8,at}}),product),/确认时间/);
});

test('confirmation metadata is an independent small snapshot and the same project version has one deterministic key',()=>{
  const value=project(),record=buildCustomerRecord(value,product);
  assert.equal(record.id,'project-001:8');assert.equal(buildCustomerRecord(value,product).id,record.id);
  assert.equal(record.orderNo,'0005127630122073211840');assert.equal(typeof record.orderNo,'string');assert.equal(record.customerName,'测试客户');
  assert.equal(record.receiver,'张**');assert.equal(record.phone,'1*********6-1234');assert.equal(record.address,'测试省测试市 ***');assert.equal(record.quantity,'21');
  assert.equal(record.productName,'九英寸白碗');assert.equal(record.sku,'BOWL-9');assert.equal(record.viewLabel,'正面');assert.equal(record.logoNames,'门店LOGO.png；示例餐厅\n欢迎光临');
  assert.equal(record.note,'绿色LOGO\n白盘不发货');assert.equal(record.confirmedAt,'2026-12-01T02:03:04.000Z');assert.doesNotMatch(JSON.stringify(record),/secret|fullproduct|placement|logoData/);
  value.customerName='后来修改';value.objects[0].logoName='后来图案.png';assert.equal(record.customerName,'测试客户');assert.match(record.logoNames,/门店LOGO/);
  const newer=project({revision:9,confirmed:{revision:9,at:'2026-12-02T00:00:00Z'}});assert.equal(buildCustomerRecord(newer,product).id,'project-001:9');
});

test('a confirmed explicit LOGO name replaces anonymous pasted names in customer records and Excel',()=>{
  const value=project({logoExportName:'杜阿姨美食铺',objects:[{id:'paste',logoSource:'image',logoName:'粘贴LOGO-1796177828886.png',logoData:'data:image/png;base64,paste'}]});
  const before=structuredClone(value),record=buildCustomerRecord(value,product);
  assert.equal(record.logoNames,'杜阿姨美食铺');assert.deepEqual(value,before);
  const sheet=unzipStored(exportCustomerWorkbook([record])).get('xl/worksheets/sheet1.xml');
  assert.match(sheet,/<c r="G2"[^>]*><is><t xml:space="preserve">杜阿姨美食铺<\/t>/);assert.doesNotMatch(sheet,/粘贴LOGO|1796177828886/);
  value.logoExportName='后来修改';value.objects[0].logoName='后来的图案.png';assert.equal(record.logoNames,'杜阿姨美食铺','确认记录保存当时名称');
  assert.equal(buildCustomerRecord(project({logoExportName:'杜阿姨美食铺.v2.PLT'}),product).logoNames,'杜阿姨美食铺.v2','与最终PLT基础名一致');
  assert.equal(buildCustomerRecord(project({logoExportName:'  '}),product).logoNames,'门店LOGO.png；示例餐厅\n欢迎光临','没有明确名称时保留原来的组合名称');
});

test('explicit quantities and separate labelled shipping fields are used without inferring values from SKU, notes or dimensions',()=>{
  for(const details of ['SKU：25*12CM 白碗\n共21件','备注：客户要21件','数量：2件和3件','数量：2件\n数量：3件','数量：1.5件','数量：-2件','数量：1234567890件'])assert.equal(buildCustomerRecord(project({orderDetails:details}),product).quantity,'',details);
  assert.equal(buildCustomerRecord(project({orderDetails:'数量：00021 件\n数量：00021 件'}),product).quantity,'00021');
  const blank=buildCustomerRecord(project({orderDetails:'13900000000 上海市某路99号 21件'}),product);assert.equal(blank.receiver,'');assert.equal(blank.phone,'');assert.equal(blank.address,'');assert.equal(blank.quantity,'');
  const conflicting=buildCustomerRecord(project({orderDetails:'收货人：张*\n收货人：李*\n电话：1***\n地址：测试***'}),product);assert.equal(conflicting.receiver,'');assert.equal(conflicting.phone,'1***');
});

test('historical confirmed project snapshots can supply product metadata without copying image payloads',()=>{
  const record=buildCustomerRecord(project({templateSnapshot:product}));assert.equal(record.productName,product.name);assert.equal(record.productId,product.id);
  const missing=buildCustomerRecord(project());assert.equal(missing.productName,'');assert.equal(missing.quantity,'21');assert.equal(missing.orderNo,'0005127630122073211840');
  assert.equal(formatCustomerConfirmationTime('2026-12-01T16:01:02Z'),'2026-12-02 00:01:02');
});

test('the real XLSX archive preserves long identifiers, Chinese multiline data and formula-like text as literal cells',()=>{
  const record=buildCustomerRecord(project({customerName:'=HYPERLINK("https://invalid.example")',note:'@客户\n+保留原文 <&>\u0000'}),product),before=structuredClone(record),bytes=exportCustomerWorkbook([record]);
  assert.ok(bytes instanceof Uint8Array);const files=unzipStored(bytes);assert.equal(files.size,8);assert.ok(files.has('[Content_Types].xml'));assert.match(files.get('xl/workbook.xml'),/name="客户数据"/);
  const sheet=files.get('xl/worksheets/sheet1.xml');assert.match(sheet,/topLeftCell="A2"/);assert.match(sheet,/<autoFilter ref="A1:S2"/);assert.match(sheet,/<c r="C2" s="2" t="inlineStr">.*0005127630122073211840/);assert.match(sheet,/=HYPERLINK\(&quot;https:\/\/invalid.example&quot;\)/);assert.match(sheet,/@客户\n\+保留原文 &lt;&amp;&gt;�/);assert.match(sheet,/<c r="H2" s="3" t="n"><v>21<\/v>/);assert.doesNotMatch(sheet,/<f(?:\s|>)/);assert.match(sheet,/2026-12-01 10:03:04/);assert.deepEqual(record,before);
  assert.equal(CUSTOMER_RECORD_COLUMNS.length,19);assert.ok(Object.isFrozen(CUSTOMER_RECORD_COLUMNS));
});

test('empty exports have headers and malformed or oversized cells are rejected rather than silently truncated',()=>{
  const sheet=unzipStored(exportCustomerWorkbook([])).get('xl/worksheets/sheet1.xml');assert.match(sheet,/<dimension ref="A1:S1"/);assert.match(sheet,/客户名称/);assert.doesNotMatch(sheet,/<row r="2"/);
  assert.throws(()=>exportCustomerWorkbook(null),/行数/);assert.throws(()=>exportCustomerWorkbook([null]),/格式/);assert.throws(()=>exportCustomerWorkbook([{note:'x'.repeat(32768)}]),/32767/);
});

test('a colour LOGO snapshot has an independent type and stable version ID without requiring or inventing confirmation',()=>{
  for(const confirmed of[null,undefined,{revision:7,at:'2026-12-01T02:03:04Z'},{revision:8,at:'2026-12-01T02:03:04Z'}]){
    const value=project({confirmed}),before=structuredClone(value),options={at:'2026-12-06T03:04:05Z',filename:'彩色LOGO.zip',fileCount:3},record=buildColorLogoRecord(value,product,options);
    assert.equal(record.id,'color-logo:project-001:8');assert.equal(record.recordType,'color-logo');assert.equal(record.recordedAt,options.at);
    assert.equal(record.filename,options.filename);assert.equal(record.fileCount,3);assert.equal(Object.hasOwn(record,'confirmedAt'),false);assert.equal(Object.hasOwn(record,'pltFilename'),false);
    assert.equal(record.receiver,'张**');assert.equal(record.phone,'1*********6-1234');assert.equal(record.quantity,'21');assert.equal(record.productName,product.name);
    assert.equal(record.logoNames,'门店LOGO.png；示例餐厅\n欢迎光临');assert.doesNotMatch(JSON.stringify(record),/secret|fullproduct|placement|logoData/);assert.deepEqual(value,before);
    assert.equal(buildColorLogoRecord(value,product,options).id,record.id);
  }
  const value=project({confirmed:null,templateSnapshot:product});assert.equal(buildColorLogoRecord(value,undefined,{at:'2026-12-06',filename:'单张.png',fileCount:1}).sku,'BOWL-9');
});

test('colour record options reject unsafe names, invalid versions or dates and PNG/ZIP count mismatches',()=>{
  const value=project({confirmed:null}),options={at:'2026-12-06',filename:'彩色LOGO.zip',fileCount:2};
  for(const patch of[{at:''},{at:'bad'},{at:null},{fileCount:0},{fileCount:1.5},{fileCount:65536},{filename:'../logo.zip'},{filename:'CON.zip'},{filename:'logo\u0000.zip'},{filename:'logo.png'},{fileCount:1}])assert.throws(()=>buildColorLogoRecord(value,product,{...options,...patch}),/无效/);
  for(const patch of[{id:''},{revision:0},{revision:NaN}])assert.throws(()=>buildColorLogoRecord({...value,...patch},product,options),/版本无效/);
});

test('Excel distinguishes colour saves from legacy customer confirmations and keeps colour confirmation time blank',()=>{
  const color=buildColorLogoRecord(project({confirmed:null}),product,{at:'2026-12-06T03:04:05Z',filename:'彩色LOGO.zip',fileCount:3}),legacy=buildCustomerRecord(project(),product);
  const bytes=exportCustomerWorkbook([{...color,confirmedAt:'2030-01-01T00:00:00Z'},legacy]),sheet=unzipStored(bytes).get('xl/worksheets/sheet1.xml');
  assert.match(sheet,/<c r="R1"[^>]*>.*记录类型/);assert.match(sheet,/<c r="S1"[^>]*>.*记录时间/);
  assert.match(sheet,/<c r="A2"[^>]*><is><t xml:space="preserve"><\/t><\/is><\/c>/);assert.doesNotMatch(sheet,/2030-01-01/);
  assert.match(sheet,/<c r="R2"[^>]*><is><t xml:space="preserve">彩色 LOGO 记录<\/t>/);assert.match(sheet,/<c r="S2"[^>]*><is><t xml:space="preserve">2026-12-06 11:04:05<\/t>/);
  assert.match(sheet,/<c r="R3"[^>]*><is><t xml:space="preserve">客户确认记录<\/t>/);assert.match(sheet,/<c r="S3"[^>]*><is><t xml:space="preserve">2026-12-01 10:03:04<\/t>/);
});


test('PLT exports list only the exact text filename and never embed the saved production payload',()=>{
  const value=project({pltText:'IN;PA PRIVATE-PRODUCTION-PAYLOAD;',pltArtifact:{text:'FULL-ARTIFACT-PRIVATE'}}),record=buildCustomerRecord(value,product);
  assert.equal(Object.hasOwn(record,'pltText'),false);assert.equal(Object.hasOwn(record,'pltArtifact'),false);
  const missing=unzipStored(exportCustomerWorkbook([record])).get('xl/worksheets/sheet1.xml');
  assert.match(missing,/<c r="Q2" s="2" t="inlineStr"><is><t xml:space="preserve"><\/t><\/is><\/c>/);
  const filename='=门店<&>定制LOGO.plt',saved={...record,hasPlt:true,pltFilename:filename,pltText:'PRIVATE-PRODUCTION-PAYLOAD'};
  const sheet=unzipStored(exportCustomerWorkbook([saved])).get('xl/worksheets/sheet1.xml');
  assert.match(sheet,/<c r="Q1"[^>]*>.*PLT文件/);assert.match(sheet,/<c r="Q2" s="2" t="inlineStr"><is><t xml:space="preserve">=门店&lt;&amp;&gt;定制LOGO.plt/);
  assert.doesNotMatch(sheet,/<f(?:\s|>)|PRIVATE-PRODUCTION-PAYLOAD|FULL-ARTIFACT-PRIVATE/);
});

test('customer information downloads only the archived plain-text fields for unconfirmed colour records',()=>{
  const record={...buildColorLogoRecord(project({confirmed:null}),product,{at:'2026-12-06T03:04:05Z',filename:'彩色LOGO.zip',fileCount:3}),
    thumbnail:'data:image/png;base64,IMAGE-PRIVATE',blob:new Blob(['PRIVATE-BLOB']),snapshot:{customerName:'CURRENT-DRAFT-PRIVATE'},pltText:'IN;PRODUCTION-PRIVATE;',confirmedAt:'2030-01-01'};
  const before=structuredClone(record),output=buildCustomerRecordInfo(record);
  assert.equal(output.filename,'客户信息_0005127630122073211840.txt');assert.equal(typeof output.text,'string');assert.match(output.text,/记录类型：彩色 LOGO 记录/);assert.match(output.text,/记录时间：2026-12-06 11:04:05/);
  for(const [label,key]of[['客户名称','customerName'],['订单编号','orderNo'],['产品名称','productName'],['商品货号','sku'],['LOGO','logoNames'],['数量','quantity'],['订单备注','note'],['收货人','receiver'],['电话','phone'],['地址','address']])assert.ok(output.text.includes(label+'：'+record[key]));
  assert.ok(output.text.includes('收货 / 商品信息：\n'+record.orderDetails));assert.doesNotMatch(output.text,/IMAGE-PRIVATE|PRIVATE-BLOB|CURRENT-DRAFT-PRIVATE|PRODUCTION-PRIVATE|2030-01-01|<html|<table|<!DOCTYPE/);assert.deepEqual(record,before);
});

test('customer information supports legacy confirmations, customer or ID filename fallbacks and safe Chinese filenames',()=>{
  const record=buildCustomerRecord(project(),product);assert.match(buildCustomerRecordInfo(record).text,/记录类型：客户确认记录\n记录时间：2026-12-01 10:03:04/);
  const customer={...record,orderNo:'',customerName:'张家餐厅'};assert.equal(buildCustomerRecordInfo(customer).filename,'客户信息_张家餐厅.txt');
  assert.equal(buildCustomerRecordInfo({...customer,customerName:''}).filename,'客户信息_project-001_8.txt');
  for(const name of['../客户/订单','C:\\客户\u0000订单','<客户> | ? *','客户'.repeat(200),'客户👩‍💻']){
    const output=buildCustomerRecordInfo({...record,orderNo:name});assert.match(output.filename,/^客户信息_.+\.txt$/u);assert.doesNotMatch(output.filename,/[\\/:*?"<>|\x00-\x1f\x7f]/);assert.ok(new TextEncoder().encode(output.filename).length<=255);
  }
  for(const value of[null,{},[],{id:'',recordType:'color-logo'},{id:'x',recordType:'other'},{...record,orderDetails:new Blob(['private'])}])assert.throws(()=>buildCustomerRecordInfo(value),/无效/);
});
