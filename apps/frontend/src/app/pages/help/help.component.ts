import { Component, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent } from '../../shared/icon.component';

@Component({
  selector: 'app-help',
  standalone: true,
  imports: [RouterLink, IconComponent],
  template: `
    <div class="page-heading">
      <div>
        <h1>คู่มือการใช้งานระบบ (User Manual)</h1>
        <p>คู่มือการใช้งานครบทุกโมดูลสำหรับร้าน ทวีศักดิ๋ ฮาร์ทแวร์ (ซื้อมาขายไป · ออกเอกสาร · สรุปกำไรและ VAT รายเดือน)</p>
      </div>
      <div class="page-actions">
        <a routerLink="/transactions/new" class="button primary">
          <app-icon name="plus" [size]="16" />
          <span>เริ่มบันทึกรายการซื้อ-ขาย</span>
        </a>
        <a routerLink="/reports/monthly" class="button">
          <app-icon name="bar-chart" [size]="16" />
          <span>ดูรายงานรายเดือน</span>
        </a>
      </div>
    </div>

    <div class="help-layout">
      <aside class="panel help-toc" aria-label="สารบัญคู่มือ">
        <div class="panel-heading">
          <h2>หัวข้อทั้งหมด</h2>
        </div>
        <div class="help-toc-list">
          @for (sec of sections; track sec.id) {
            <button
              type="button"
              class="help-toc-btn"
              [class.active]="activeSection() === sec.id"
              (click)="scrollTo(sec.id)"
            >
              {{ sec.title }}
            </button>
          }
        </div>
      </aside>

      <div class="pmts-card-stack">
        <section id="sec-workflow" class="panel">
          <div class="panel-heading">
            <h2>1. ภาพรวมและขั้นตอนการทำงาน (Workflow ซื้อมาขายไป)</h2>
          </div>
          <div class="form-section help-body">
            <p>
              ระบบออกแบบให้บันทึกข้อมูลครั้งเดียวแล้วส่งต่อได้ครบทั้ง <strong>ต้นทุนซื้อ → ใบแจ้งหนี้ → ใบเสร็จ/ใบกำกับภาษี → สรุปกำไรและภาษีรายเดือน</strong>
            </p>
            <div class="help-flow">
              <div class="flow-step">
                <span class="step-num">1</span>
                <div>
                  <strong>บันทึกรายการซื้อ-ขาย</strong>
                  <p>กรอกลูกค้า, PO Number, สินค้าราคาขาย และต้นทุนซื้อ/ค่าขนส่งหลายรายการ</p>
                </div>
              </div>
              <div class="flow-step">
                <span class="step-num">2</span>
                <div>
                  <strong>สร้างใบแจ้งหนี้ / วางบิล</strong>
                  <p>กด "สร้างใบแจ้งหนี้" จากรายการซื้อ-ขาย ตรวจสอบและกด "ออกเอกสารจริง (Issue)"</p>
                </div>
              </div>
              <div class="flow-step">
                <span class="step-num">3</span>
                <div>
                  <strong>ออกใบเสร็จ / ใบกำกับภาษี</strong>
                  <p>ดึงใบแจ้งหนี้ที่ออกแล้ว 1 ใบ หรือกด Transfer หลายใบพร้อมกัน เลือกวันที่ออกบิลได้</p>
                </div>
              </div>
              <div class="flow-step">
                <span class="step-num">4</span>
                <div>
                  <strong>ติดตามรับเงิน &amp; กำไรรายเดือน</strong>
                  <p>ดูยอดขาย ต้นทุน กำไรขั้นต้น Margin % และ VAT สุทธิได้ที่ Dashboard และรายงานรายเดือน</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="sec-transactions" class="panel">
          <div class="panel-heading">
            <h2>2. รายการซื้อ-ขายและต้นทุน (/transactions)</h2>
            <a routerLink="/transactions" class="text-button">ไปหน้านี้</a>
          </div>
          <div class="form-section help-body">
            <ul>
              <li><strong>ข้อมูลรายการ:</strong> เลือกวันที่, ลูกค้า, กรอก <code>PR / PO Number</code> (บังคับ), สถานะจัดส่ง (<code>รอดำเนินการ / สั่งซื้อแล้ว / ส่งสินค้าแล้ว / ยกเลิก</code>) และวันที่จัดส่ง</li>
              <li><strong>รายการขาย:</strong> เลือกสินค้าจากคลัง หรือพิมพ์รายการใหม่เองได้ ระบบจะคำนวณส่วนลดและ VAT ขาย (แยก VAT นอก / รวม VAT ใน / 0% / ยกเว้น)</li>
              <li><strong>ต้นทุนซื้อและค่าใช้จ่าย:</strong> กด <code>+ เพิ่มรายการต้นทุน</code> เพิ่มได้หลายรายการต่อ 1 บิล (เช่น ค่าสินค้า + ค่าขนส่ง) ระบุผู้ขาย/ร้านค้า, ผู้จ่ายเงิน, แหล่งเงิน (กองกลาง / สำรองส่วนตัว), ประเภท VAT ซื้อ และติ๊ก "เคลม VAT" หากขอคืนภาษีซื้อได้</li>
              <li><strong>ส่งต่อสร้างใบแจ้งหนี้:</strong> กดปุ่ม <code>สร้างใบแจ้งหนี้</code> เพื่อสร้างร่างใบแจ้งหนี้ทันทีโดยข้อมูลไม่สูญหาย</li>
            </ul>
          </div>
        </section>

        <section id="sec-invoices" class="panel">
          <div class="panel-heading">
            <h2>3. ใบแจ้งหนี้ / วางบิล (/invoices)</h2>
            <a routerLink="/invoices" class="text-button">ไปหน้านี้</a>
          </div>
          <div class="form-section help-body">
            <ul>
              <li><strong>เลขที่เอกสาร &amp; PO Number:</strong> ช่องเลขที่เอกสารเว้นว่างเพื่อให้ระบบรันอัตโนมัติ (เช่น <code>IV2026120001</code>) หรือระบุเองได้ ส่วน <code>PO Number</code> เป็นข้อมูลบังคับกรอก</li>
              <li><strong>บันทึกลงคลังสินค้าอัตโนมัติ:</strong> หากพิมพ์รายการสินค้าใหม่ที่ยังไม่มีในคลัง ระบบจะสร้างรหัสสินค้า (<code>HW-XXX</code>) บันทึกเก็บไว้ให้อัตโนมัติ</li>
              <li><strong>แก้ไขเอกสารที่ออกแล้ว:</strong> กดเมนู <code>แก้ไขเอกสาร</code> ในหน้ารายการ หรือปุ่ม <code>แก้ไขเอกสาร</code> ในหน้าเอกสารเพื่อแก้ไขข้อมูลและออก PDF ใหม่</li>
              <li><strong>พิมพ์ &amp; ส่งออก:</strong> กดดูตัวอย่าง A4 / พิมพ์ได้ทันที (3 ชุด: ต้นฉบับลูกค้า + สำเนาบริษัท 2 ชุด พร้อมหมายเหตุ/เงื่อนไขท้ายเอกสาร) หรือส่งออก Excel / ZIP</li>
              <li><strong>การยกเลิก vs ลบถาวร:</strong> "ยกเลิก" จะเก็บประวัติและไม่นำเลขกลับมาใช้ซ้ำ ส่วน "ลบถาวร" (เฉพาะ Admin) จะลบเอกสารออกและนำเลขที่เอกสารกลับมาใช้ซ้ำได้ (ต้องไม่มีใบเสร็จค้างอ้างอิง)</li>
            </ul>
          </div>
        </section>

        <section id="sec-bills" class="panel">
          <div class="panel-heading">
            <h2>4. ใบเสร็จรับเงิน / ใบกำกับภาษี (/bills)</h2>
            <a routerLink="/bills" class="text-button">ไปหน้านี้</a>
          </div>
          <div class="form-section help-body">
            <ul>
              <li><strong>ดึงใบแจ้งหนี้:</strong> กด <code>ดึงใบแจ้งหนี้มาออกใบเสร็จ</code> แล้วติ๊กเลือกใบแจ้งหนี้ที่ออกแล้วของลูกค้ารายเดียวกันเพื่อเปิดฟอร์มแก้ไขรายละเอียดการรับเงิน (เงินโอน / เงินสด / เช็ค)</li>
              <li><strong>Transfer หลายใบอัตโนมัติ:</strong> ติ๊กเลือกใบแจ้งหนี้ 1 ใบขึ้นไป กด <code>Transfer เป็นใบเสร็จ</code> ระบุวันที่ออกใบเสร็จ (ค่าเริ่มต้นคือวันนี้) ระบบจะออกใบเสร็จจริงแยกทีละใบให้อัตโนมัติ (ใช้เลขเดียวกับใบแจ้งหนี้)</li>
              <li><strong>แก้ไขและลบ:</strong> รองรับการแก้ไขใบเสร็จที่ออกแล้ว, เพิ่ม/ลบแถวรายการในฟอร์ม และปุ่มลบถาวรทั้งแบบรายใบและแบบติ๊กเลือกหลายใบ (ระบบคำนวณสถานะชำระเงินของใบแจ้งหนี้อ้างอิงกลับให้อัตโนมัติ)</li>
              <li><strong>PDF 2 ชุด:</strong> พิมพ์ต้นฉบับสำหรับลูกค้า + สำเนาสำหรับบัญชี พร้อมหมายเหตุ/เงื่อนไขท้ายเอกสาร</li>
            </ul>
          </div>
        </section>

        <section id="sec-reports" class="panel">
          <div class="panel-heading">
            <h2>5. รายงานสรุปกำไรรายเดือน และ Dashboard (/reports/monthly)</h2>
            <a routerLink="/reports/monthly" class="text-button">ไปหน้านี้</a>
          </div>
          <div class="form-section help-body">
            <ul>
              <li><strong>เกณฑ์วันที่:</strong> อ้างอิงตาม <em>วันที่ออกใบแจ้งหนี้</em> (รายการที่ยังไม่เปิดบิลใช้วันที่บันทึกรายการ) และแสดง <em>ยอดรับเงินจริงในเดือน</em> แยกตามวันที่ใบเสร็จ</li>
              <li><strong>สูตรคำนวณหลัก:</strong>
                <ul>
                  <li><code>ต้นทุนจ่ายจริงรวม</code> = ผลรวมยอดจ่ายจริงของต้นทุนและค่าใช้จ่ายทั้งหมด (รวม VAT ซื้อที่จ่าย)</li>
                  <li><code>กำไรขั้นต้น (Gross Profit)</code> = ยอดขายก่อน VAT − ต้นทุนจ่ายจริงรวม</li>
                  <li><code>Profit Margin (%)</code> = (กำไรขั้นต้น ÷ ยอดขายก่อน VAT) × 100</li>
                  <li><code>VAT สุทธิ</code> = VAT ขาย − VAT ซื้อที่มีสิทธิ์ใช้เครดิตภาษี</li>
                </ul>
              </li>
              <li><strong>ตัวกรอง &amp; ส่งออก:</strong> กรองตามเดือน/ปี, ลูกค้า, ผู้จ่ายเงิน, สถานะชำระเงิน และสถานะจัดส่ง พร้อมส่งออกไฟล์ <strong>Excel (.xlsx)</strong> และ <strong>PDF (A4 แนวนอน)</strong></li>
              <li><strong>Dashboard (/home):</strong> เลือกเดือนเพื่อดู KPI กำไร/VAT และกราฟแท่งเปรียบเทียบ ยอดขาย − ต้นทุน − กำไร 6 เดือนล่าสุด</li>
            </ul>
          </div>
        </section>

        <section id="sec-master" class="panel">
          <div class="panel-heading">
            <h2>6. ข้อมูลหลัก การตั้งค่า สิทธิ์ผู้ใช้ และคีย์ลัด</h2>
          </div>
          <div class="form-section help-body">
            <ul>
              <li><strong>ข้อมูลหลัก:</strong> จัดการ <a routerLink="/customers">ลูกค้า</a> (นำเข้า Excel ได้), <a routerLink="/suppliers">ผู้ขาย (Suppliers)</a>, และ <a routerLink="/products">สินค้าและบริการ</a></li>
              <li><strong>ตั้งค่าบริษัท &amp; เงื่อนไขท้ายเอกสาร (<a routerLink="/settings">ตั้งค่าและประวัติ</a>):</strong> แก้ไขชื่อบริษัท ที่อยู่ เลขผู้เสียภาษี โลโก้ ลายเซ็น อัตรา VAT และ "หมายเหตุ/เงื่อนไขมาตรฐาน" ที่จะแสดงบนใบแจ้งหนี้และใบเสร็จทุกใบ</li>
              <li><strong>สิทธิ์ผู้ใช้งาน 3 ระดับ:</strong>
                <ul>
                  <li><strong>Admin:</strong> ใช้งานได้ทุกเมนู รวมถึงตั้งค่าบริษัท จัดการผู้ใช้ และลบเอกสารถาวร</li>
                  <li><strong>Operator:</strong> บันทึก/แก้ไขรายการซื้อ-ขาย ใบแจ้งหนี้ ใบเสร็จ ลูกค้า ผู้ขาย สินค้า (ไม่สามารถลบเอกสารถาวร)</li>
                  <li><strong>Viewer:</strong> ดูข้อมูลรายงานและดาวน์โหลดเอกสารอย่างเดียว</li>
                </ul>
              </li>
              <li><strong>คีย์ลัดและโหมดสี:</strong> กด <code>Ctrl + K</code> เพื่อค้นหา/กระโดดข้ามเมนูทันที, กด <code>Esc</code> เพื่อปิดหน้าต่าง/เมนู, และสลับโหมดสว่าง-มืดได้จากสวิตช์ด้านบนขวา</li>
            </ul>
          </div>
        </section>
      </div>
    </div>
  `,
  styles: [
    `
      .help-layout {
        display: grid;
        grid-template-columns: 240px 1fr;
        gap: 16px;
        align-items: start;
      }
      @media (max-width: 960px) {
        .help-layout {
          grid-template-columns: 1fr;
        }
      }
      .help-toc {
        position: sticky;
        top: 76px;
      }
      .help-toc-list {
        padding: 10px;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .help-toc-btn {
        text-align: left;
        background: transparent;
        border: none;
        border-radius: 8px;
        padding: 8px 10px;
        font-size: 12.5px;
        font-weight: 500;
        color: var(--mh-ink-soft);
        cursor: pointer;
        transition: background-color 150ms ease, color 150ms ease;
      }
      .help-toc-btn:hover {
        background: var(--mh-surface-muted);
      }
      .help-toc-btn.active {
        background: var(--mh-primary-soft);
        color: var(--mh-primary);
        font-weight: 600;
      }
      .help-body {
        font-size: 13px;
        line-height: 1.65;
        color: var(--mh-ink-soft);
      }
      .help-body p {
        margin: 0 0 12px;
      }
      .help-body ul {
        margin: 0;
        padding-left: 20px;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .help-body ul ul {
        margin-top: 6px;
      }
      .help-body code {
        background: var(--mh-surface-muted);
        border: 1px solid var(--mh-border);
        border-radius: 5px;
        padding: 1px 6px;
        font-size: 12px;
      }
      .help-flow {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 12px;
      }
      @media (max-width: 720px) {
        .help-flow {
          grid-template-columns: 1fr;
        }
      }
      .flow-step {
        display: flex;
        gap: 12px;
        padding: 12px 14px;
        border-radius: 12px;
        background: var(--mh-surface-muted);
        border: 1px solid var(--mh-border);
      }
      .flow-step p {
        margin: 4px 0 0;
        font-size: 12px;
        color: var(--mh-muted);
      }
      .step-num {
        width: 26px;
        height: 26px;
        border-radius: 999px;
        background: var(--mh-primary);
        color: #ffffff;
        font-weight: 700;
        font-size: 12px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
    `,
  ],
})
export class HelpComponent {
  readonly activeSection = signal('sec-workflow');

  readonly sections = [
    { id: 'sec-workflow', title: '1. ภาพรวมและขั้นตอนใช้งาน' },
    { id: 'sec-transactions', title: '2. รายการซื้อ-ขายและต้นทุน' },
    { id: 'sec-invoices', title: '3. ใบแจ้งหนี้ / วางบิล' },
    { id: 'sec-bills', title: '4. ใบเสร็จรับเงิน / ใบกำกับภาษี' },
    { id: 'sec-reports', title: '5. รายงานกำไรรายเดือน & Dashboard' },
    { id: 'sec-master', title: '6. ข้อมูลหลัก การตั้งค่า และคีย์ลัด' },
  ];

  scrollTo(id: string): void {
    this.activeSection.set(id);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }
}
