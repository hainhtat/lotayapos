import {fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {beforeEach,describe,expect,it,vi} from "vitest";
import {MemoryRouter} from "react-router-dom";
import "@/i18n";
import {FinancePage} from "./finance-page";

const apiMock=vi.hoisted(()=>vi.fn());
const authState=vi.hoisted(()=>({role:"FINANCE"}));
vi.mock("@/lib/api",()=>({api:apiMock}));
vi.mock("@/app/auth",()=>({useAuth:()=>({user:{id:"user-1",name:"Finance",email:"finance@example.com",role:authState.role}})}));
const ledger=[
  {account:"WALLET_CASH",debit:125000,credit:25000,balance:100000},
  {account:"WALLET_KBZ_PAY",debit:50000,credit:10000,balance:40000},
  {account:"WALLET_WAVE_PAY",debit:75000,credit:15000,balance:60000},
  {account:"OS_ADVANCE_RECEIVABLE",debit:200000,credit:50000,balance:150000},
  {account:"OS_SETTLEMENT_OFFSET",debit:10000,credit:0,balance:10000},
  {account:"OS_RETURN_DEDUCTION",debit:0,credit:0,balance:0},
];
const ledgerReport={accounts:ledger,entries:[],totalDebit:250000,totalCredit:50000,difference:200000,balanced:false};
const emptyPendingReturns={items:[],summary:{count:0,totalRecoverableAmount:0}};
const batch={id:"batch-1",label:"Shop 11.08.2026",pickupDate:"2026-08-11T00:00:00.000Z",advancePaid:50000,advancePosted:false,shop:{name:"Shop"},parcels:[{status:"CREATED"},{status:"CREATED"}]};
function renderPage(initialEntry="/finance"){const queryClient=new QueryClient({defaultOptions:{queries:{retry:false}}});return render(<MemoryRouter initialEntries={[initialEntry]}><QueryClientProvider client={queryClient}><FinancePage/></QueryClientProvider></MemoryRouter>)}

describe("FinancePage",()=>{
  beforeEach(()=>{authState.role="FINANCE";apiMock.mockReset();apiMock.mockImplementation((path:string)=>{
    if(path==="/operations/batches")return Promise.resolve({data:[batch]});
    if(path==="/finance/expense-categories")return Promise.resolve({data:[{id:"fuel",code:"FUEL",nameEn:"Fuel",nameMy:"ဆီဖိုး",active:true}]});
    if(path.startsWith("/finance/expenses?"))return Promise.resolve({data:[]});
    if(path==="/master-data/shops"||path==="/master-data")return Promise.resolve({data:path==="/master-data"?{hubs:[]}:[]});
    if(path.startsWith("/finance/os-accounts"))return Promise.resolve({data:{shops:[{shop:{id:"shop-1",name:"SNMD"},hubId:"hub-1",returnedCod:75000,creditAvailable:25000}]}});
    if(path.startsWith("/finance/os-pending-returns"))return Promise.resolve({data:emptyPendingReturns});
    if(path.startsWith("/finance/rider-outstanding")||path.startsWith("/finance/os-settlement"))return Promise.resolve({data:[]});
    return Promise.resolve({data:ledgerReport});
  })});

  it("opens the canonical settlement route on the settlement workspace", async () => {
    renderPage("/finance/settlements");
    expect(await screen.findByRole("tab", { name: "OS & riders" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: "OS & riders" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open OS handover documents" })).toHaveAttribute("href", "/operations/returns");
  });

  it("renders wallet cards from ledger balances",async()=>{
    renderPage();
    await waitFor(()=>expect(within(screen.getByText("Cash wallet").parentElement!.parentElement!).getByText("100,000 MMK")).toBeInTheDocument());
    expect(within(screen.getByText("Total wallet balance").parentElement!).getByText("200,000 MMK")).toBeInTheDocument();
    expect(document.querySelector('img[src="/brands/kbzpay.png"]')).toBeInTheDocument();
    expect(document.querySelector('img[src="/brands/wavepay.png"]')).toBeInTheDocument();
    expect(screen.getByText("OS cashbook snapshot")).toBeInTheDocument();
    expect(screen.getByText("Total wallet balance").compareDocumentPosition(screen.getByText("OS cashbook snapshot")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect((await screen.findAllByText("OS credits recorded")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("75,000 MMK").length).toBeGreaterThan(0);
    expect(screen.getAllByText("25,000 MMK").length).toBeGreaterThan(0);
    expect(screen.getAllByText("150,000 MMK").length).toBeGreaterThan(0);
    expect(screen.getAllByText("40,000 MMK")).toHaveLength(2);
    expect(screen.getAllByText("60,000 MMK")).toHaveLength(2);
  });

  it("includes a negative wallet balance in the combined total", async () => {
    apiMock.mockImplementation((path: string) => path === "/finance/ledger/summary"
      ? Promise.resolve({ data: { ...ledgerReport, accounts: ledger.map((line) => line.account === "WALLET_CASH" ? { ...line, balance: -10000 } : line) } })
      : Promise.resolve({ data: [] }));
    renderPage();
    expect(await within(screen.getByText("Total wallet balance").parentElement!).findByText("90,000 MMK")).toBeInTheDocument();
  });

  it("lets a Superadmin set an actual wallet balance through an auditable adjustment", async () => {
    authState.role = "SUPERADMIN";
    apiMock.mockImplementation((path: string, init?: RequestInit) => {
      if (path === "/master-data") return Promise.resolve({ data: { hubs: [{ id: "hub-1", name: "Yangon" }] } });
      if (path === "/operations/batches" || path === "/finance/expense-categories" || path.startsWith("/finance/expenses?")) return Promise.resolve({ data: [] });
      if (path === "/finance/cashbook/adjustments" && init) return Promise.resolve({ data: { id: "adjustment-1" } });
      return Promise.resolve({ data: ledgerReport });
    });
    const user = userEvent.setup();
    renderPage();
    await user.click((await screen.findAllByRole("button", { name: "Adjust wallet balance" }))[0]);
    const dialog = screen.getByRole("dialog");
    await user.selectOptions(within(dialog).getByLabelText("Hub"), "hub-1");
    await user.clear(within(dialog).getByLabelText("Actual balance in hand"));
    await user.type(within(dialog).getByLabelText("Actual balance in hand"), "125000");
    await user.type(within(dialog).getByLabelText("Reason / paper-record reference"), "Counted cash after pending returns");
    await user.click(within(dialog).getByRole("button", { name: "Record adjustment" }));
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith("/finance/cashbook/adjustments", expect.objectContaining({ method: "POST" })));
    const call = apiMock.mock.calls.find(([path]) => path === "/finance/cashbook/adjustments")!;
    expect(JSON.parse(call[1].body)).toMatchObject({ hubId: "hub-1", wallet: "CASH", amount: 25000, direction: "INCREASE", reason: "Counted cash after pending returns", idempotencyKey: expect.any(String) });
  });

  it("hides posting actions when batch advances are already posted", async () => {
    apiMock.mockImplementation((path: string) => {
      if (path === "/operations/batches") return Promise.resolve({ data: [{ ...batch, advancePosted: true }] });
      if (path === "/finance/expense-categories" || path.startsWith("/finance/expenses?")) return Promise.resolve({ data: [] });
      return Promise.resolve({ data: ledgerReport });
    });
    renderPage();
    await screen.findByText("Finance overview");
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Earlier advances needing wallet details" })).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Record wallet details" })).not.toBeInTheDocument();
  });

  it("requires review and confirmation before posting pickup advances",async()=>{
    apiMock.mockImplementation((path:string,init?:RequestInit)=>{
      if(path==="/operations/batches")return Promise.resolve({data:[batch]});
      if(path==="/operations/batches/batch-1/pickup-advances"&&init)return Promise.resolve({data:{batchId:"batch-1",postedCount:1,alreadyPosted:false}});
      if(path==="/finance/expense-categories")return Promise.resolve({data:[]});
      if(path.startsWith("/finance/expenses?"))return Promise.resolve({data:[]});
      return Promise.resolve({data:ledgerReport});
    });
    const user=userEvent.setup();
    renderPage();
    await screen.findByText("Wallet details needed");
    await user.click(screen.getByRole("button",{name:"Record wallet details"}));
    const dialog=screen.getByRole("dialog");
    expect(within(dialog).getByText("Shop 11.08.2026")).toBeInTheDocument();
    expect(within(dialog).getByText("Wallet deduction")).toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText("Funding wallet"),"KBZ_PAY");
    await user.click(within(dialog).getByRole("button",{name:"Confirm payment"}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith("/operations/batches/batch-1/pickup-advances",{method:"POST",body:JSON.stringify({fundingWallet:"KBZ_PAY"})}));
    expect(await screen.findByRole("status")).toHaveTextContent("50,000 MMK");
  });

  it("applies ledger reconciliation filters",async()=>{
    renderPage();
    fireEvent.click(screen.getByRole("button",{name:/view reconciliation/i}));
    fireEvent.change(screen.getByLabelText("From date"),{target:{value:"2026-08-01"}});
    fireEvent.change(screen.getByLabelText("Account"),{target:{value:"WALLET_CASH"}});
    fireEvent.click(screen.getByRole("button",{name:"Apply filters"}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith("/finance/ledger/summary?from=2026-08-01&account=WALLET_CASH"));
  });

  it("records a categorized wallet expense with integer MMK",async()=>{
    apiMock.mockImplementation((path:string,init?:RequestInit)=>{
      if(path==="/operations/batches")return Promise.resolve({data:[batch]});
      if(path==="/finance/expense-categories")return Promise.resolve({data:[{id:"fuel",code:"FUEL",nameEn:"Fuel",nameMy:"ဆီဖိုး",active:true}]});
      if(path.startsWith("/finance/expenses?")&&!init)return Promise.resolve({data:[]});
      if(path==="/finance/expenses"&&init)return Promise.resolve({data:{id:"expense-1"}});
      return Promise.resolve({data:ledgerReport});
    });
    const user=userEvent.setup();
    renderPage();
    await screen.findByRole("option",{name:"Fuel"});
    await user.selectOptions(screen.getByLabelText("Expense category"),"fuel");
    await user.selectOptions(screen.getByLabelText("Expense wallet"),"WAVE_PAY");
    await user.type(screen.getByLabelText("Amount"),"12500");
    await user.type(screen.getByLabelText("Description"),"Rider fuel");
    await user.click(screen.getByRole("button",{name:"Record expense"}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith("/finance/expenses",expect.objectContaining({
      method:"POST",
      body:expect.stringContaining('"categoryId":"fuel","wallet":"WAVE_PAY","amount":12500,"description":"Rider fuel"'),
    })));
  });

  it("requires a Superadmin to select the expense hub and sends it with the expense", async () => {
    authState.role = "SUPERADMIN";
    apiMock.mockImplementation((path: string, init?: RequestInit) => {
      if (path === "/master-data") return Promise.resolve({ data: { hubs: [{ id: "hub-1", name: "Yangon" }] } });
      if (path === "/finance/expense-categories") return Promise.resolve({ data: [{ id: "fuel", code: "FUEL", nameEn: "Fuel", nameMy: "ဆီဖိုး", active: true }] });
      if (path.startsWith("/finance/expenses?") && !init) return Promise.resolve({ data: [] });
      if (path === "/finance/expenses" && init) return Promise.resolve({ data: { id: "expense-1" } });
      if (path === "/operations/batches") return Promise.resolve({ data: [] });
      return Promise.resolve({ data: ledgerReport });
    });
    const user = userEvent.setup();
    renderPage();
    const expenseHub = screen.getByLabelText("Expense hub");
    await waitFor(() => expect(within(expenseHub).getByRole("option", { name: "Yangon" })).toBeInTheDocument());
    await user.selectOptions(expenseHub, "hub-1");
    await user.selectOptions(screen.getByLabelText("Expense category"), "fuel");
    await user.type(screen.getByLabelText("Amount"), "6000");
    await user.type(screen.getByLabelText("Description"), "YCDC");
    await user.click(screen.getByRole("button", { name: "Record expense" }));
    await waitFor(() => {
      const call = apiMock.mock.calls.find(([path]) => path === "/finance/expenses");
      expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({ hubId: "hub-1", amount: 6000, description: "YCDC" });
    });
  });

  it("shows COD, fee, and commission breakdown in rider outstanding rows", async () => {
    apiMock.mockImplementation((path: string) => {
      if (path.startsWith("/finance/rider-outstanding?")) return Promise.resolve({ data: [{
        rider: { id: "rider-1", name: "Aung Rider", username: "aung" },
        parcelCount: 3,
        cod: 30000,
        fees: 6000,
        commission: 2400,
        salaryDeduction: 0,
        expectedAmount: 33600,
        declaredAmount: null,
        paidAmount: 0,
        outstandingAmount: 33600,
        settlementStatus: null,
      }] });
      if (path === "/operations/batches" || path === "/finance/expense-categories" || path.startsWith("/finance/expenses?") || path === "/master-data/shops" || path.startsWith("/finance/os-settlement")) return Promise.resolve({ data: [] });
      return Promise.resolve({ data: ledgerReport });
    });
    renderPage("/finance?tab=settlements#rider-outstanding");
    const rider = await screen.findByText("Aung Rider");
    const row = rider.closest("tr")!;
    expect(within(row).getByText("COD")).toBeInTheDocument();
    expect(within(row).getByText("30,000 MMK")).toBeInTheDocument();
    expect(within(row).getByText("Delivery fees")).toBeInTheDocument();
    expect(within(row).getByText("6,000 MMK")).toBeInTheDocument();
    expect(within(row).getByText("Commission")).toBeInTheDocument();
    expect(within(row).getByText("-2,400 MMK")).toBeInTheDocument();
  });

  it("shows selected business-date receipt channels beside cumulative outstanding balance", async () => {
    apiMock.mockImplementation((path: string) => {
      if(path.startsWith("/finance/rider-outstanding?"))return Promise.resolve({data:[{rider:{id:"rider-1",name:"Aung Rider"},parcelCount:2,cod:50000,fees:4000,commission:2000,salaryDeduction:0,expectedAmount:52000,recognizedAmount:200000,declaredAmount:null,paidAmount:150000,outstandingAmount:50000,settlementStatus:"POSTED",receipts:[{lines:[{wallet:"CASH",amount:100000},{wallet:"KBZ_PAY",amount:50000},{wallet:"WAVE_PAY",amount:0}]}]}]});
      if(path==="/operations/batches"||path==="/finance/expense-categories"||path.startsWith("/finance/expenses?")||path==="/master-data/shops"||path.startsWith("/finance/os-settlement"))return Promise.resolve({data:[]});
      return Promise.resolve({data:ledgerReport});
    });
    renderPage("/finance?tab=settlements#rider-outstanding");
    const row=(await screen.findByText("Aung Rider")).closest("tr")!;
    expect(screen.getByText("Expected today")).toBeInTheDocument();
    expect(screen.getByText("Received today · Total")).toBeInTheDocument();
    expect(within(row).getByText("100,000 MMK")).toBeInTheDocument();
    expect(screen.getByText("Outstanding balance")).toBeInTheDocument();
    expect(within(row).getByText("52,000 MMK")).toBeInTheDocument();
    expect(within(row).queryByText("200,000 MMK")).not.toBeInTheDocument();
  });

  it("shows rider outstanding and records an auditable manual payment", async () => {
    apiMock.mockImplementation((path: string, init?: RequestInit) => {
      if (path === "/operations/batches") return Promise.resolve({ data: [] });
      if (path === "/finance/expense-categories") return Promise.resolve({ data: [] });
      if (path.startsWith("/finance/expenses?")) return Promise.resolve({ data: [] });
      if (path === "/master-data/shops") return Promise.resolve({ data: [] });
      if (path.startsWith("/finance/os-settlement-drafts")) return Promise.resolve({ data: [] });
      if (path.startsWith("/finance/rider-outstanding?")) return Promise.resolve({ data: [{
        rider: { id: "rider-1", name: "Aung Rider", username: "aung" },
        parcelCount: 3,
        cod: 30000,
        fees: 6000,
        commission: 2400,
        salaryDeduction: 0,
        expectedAmount: 33600,
        declaredAmount: null,
        paidAmount: 0,
        outstandingAmount: 33600,
        settlementStatus: null,
      }] });
      if (path === "/finance/rider-settlements" && init) return Promise.resolve({ data: { id: "settlement-1" } });
      return Promise.resolve({ data: ledgerReport });
    });
    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(apiMock.mock.calls.some(([path]) => path === "/finance/ledger/summary")).toBe(true));
    const ledgerCallsBeforeSettlement = apiMock.mock.calls.filter(([path]) => path === "/finance/ledger/summary").length;
    await user.click(screen.getByRole("tab", { name: "OS & riders" }));

    expect(await screen.findByText("Aung Rider")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Record payment" }));
    const dialog = screen.getByText("Record rider payment").closest("form")!;
    await user.type(within(dialog).getByLabelText("Reason"), "Counter payment");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(apiMock).toHaveBeenCalledWith("/finance/rider-settlements", expect.anything()));
    await waitFor(() => expect(apiMock.mock.calls.filter(([path]) => path === "/finance/ledger/summary").length).toBeGreaterThan(ledgerCallsBeforeSettlement));
    const paymentCall = apiMock.mock.calls.find(([path]) => path === "/finance/rider-settlements")!;
    expect(paymentCall[1].method).toBe("POST");
    expect(JSON.parse(paymentCall[1].body)).toEqual({
      riderId: "rider-1",
      businessDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      cash: 33600,
      kbzPay: 0,
      wavePay: 0,
      manualEntryReason: "Counter payment",
      varianceReason: "Counter payment",
      idempotencyKey: expect.stringMatching(/^rider-receipt-/),
    });
  });

  it("keeps partial rider receivables payable and shows date wallet receipts", async () => {
    apiMock.mockImplementation((path: string) => {
      if (path.startsWith("/finance/rider-outstanding?")) return Promise.resolve({ data: [{
        rider: { id: "rider-1", name: "Aung Rider" }, parcelCount: 3, cod: 30000, fees: 6000,
        commission: 2400, salaryDeduction: 0, expectedAmount: 33600, declaredAmount: 10000,
        paidAmount: 10000, outstandingAmount: 23600, settlementStatus: "PARTIAL",
        receipts: [{ id: "receipt-1", lines: [{ wallet: "KBZ_PAY", amount: 6000 }, { wallet: "CASH", amount: 4000 }] }],
      }] });
      if (path === "/operations/batches" || path === "/finance/expense-categories" || path.startsWith("/finance/expenses?") || path === "/master-data/shops" || path.startsWith("/finance/os-settlement")) return Promise.resolve({ data: [] });
      return Promise.resolve({ data: ledgerReport });
    });
    renderPage("/finance?tab=settlements&businessDate=2026-08-12#rider-outstanding");
    const row=(await screen.findByText("Aung Rider")).closest("tr")!;
    expect(within(row).getByText("4,000 MMK")).toBeInTheDocument();
    expect(within(row).getAllByText("6,000 MMK").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Record another payment" })).toBeEnabled();
    expect(within(screen.getByText("Rider outstanding payments").closest("section")!).getByLabelText("Business date")).toHaveValue("2026-08-12");
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith("/finance/rider-outstanding?businessDate=2026-08-12"));
  });

  it("uses selected business-date expected receivable and keeps cumulative unpaid balance separate", async () => {
    apiMock.mockImplementation((path: string) => {
      if (path.startsWith("/finance/rider-outstanding?")) return Promise.resolve({ data: [{
        rider: { id: "rider-1", name: "Aung Rider" }, parcelCount: 1, cod: 52000, fees: 4000,
        commission: 2000, salaryDeduction: 0, expectedAmount: 56000, recognizedAmount: 54000,
        declaredAmount: null, paidAmount: 10000, outstandingAmount: 44000, settlementStatus: "PARTIAL",
        receipts: [{ id: "one", lines: [{ wallet: "CASH", amount: 4000 }, { wallet: "CASH", amount: 6000 }] }],
      }] });
      if (path === "/operations/batches" || path === "/finance/expense-categories" || path.startsWith("/finance/expenses?") || path === "/master-data/shops" || path.startsWith("/finance/os-settlement")) return Promise.resolve({ data: [] });
      return Promise.resolve({ data: ledgerReport });
    });
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole("tab", { name: "OS & riders" }));
    const rider = await screen.findByText("Aung Rider");
    expect(rider.closest("tr")).toHaveTextContent("56,000 MMK");
    expect(rider.closest("tr")).toHaveTextContent("10,000 MMK");
    expect(rider.closest("tr")).toHaveTextContent("44,000 MMK");
  });

  it.skip("legacy: renders previous batch settlement components and filters by online shop", async () => {
    apiMock.mockImplementation((path: string) => {
      if (path === "/operations/batches") return Promise.resolve({ data: [] });
      if (path === "/finance/expense-categories") return Promise.resolve({ data: [] });
      if (path.startsWith("/finance/expenses?")) return Promise.resolve({ data: [] });
      if (path.startsWith("/finance/rider-outstanding?")) return Promise.resolve({ data: [] });
      if (path === "/master-data/shops") return Promise.resolve({ data: [{ id: "shop-1", name: "SNMD" }] });
      if (path.startsWith("/finance/os-settlements")) return Promise.resolve({ data: [] });
      if (path.startsWith("/finance/os-settlement-drafts")) return Promise.resolve({ data: [{
        id: "batch-old", label: "SNMD old batch", pickupDate: "2026-08-10T00:00:00.000Z",
        shop: { id: "shop-1", name: "SNMD" }, parcelCount: 2, advancePaid: 20000,
        collectedCod: 18000, deliveryFees: 4000, returnedAdvance: 2000, unresolvedCount: 1,
        eligible: false, ineligibleReason: "unresolved", settled: false,
      }] });
      return Promise.resolve({ data: ledgerReport });
    });
    const user = userEvent.setup();
    renderPage("/finance?tab=settlements");

    await screen.findByRole("option", { name: "SNMD" });
    await user.selectOptions(screen.getByRole("combobox", { name: "Online shop" }), "shop-1");
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith("/finance/os-settlement-drafts?shopId=shop-1"));
    expect(await screen.findByText("SNMD old batch")).toBeInTheDocument();
    expect(screen.getByText("18,000 MMK")).toBeInTheDocument();
  });

  it.skip("legacy: previews selected completed batches and posts the reviewed immutable OS settlement", async () => {
    apiMock.mockImplementation((path: string, init?: RequestInit) => {
      if (path === "/operations/batches") return Promise.resolve({ data: [] });
      if (path === "/finance/expense-categories" || path.startsWith("/finance/expenses?")) return Promise.resolve({ data: [] });
      if (path.startsWith("/finance/rider-outstanding?")) return Promise.resolve({ data: [] });
      if (path === "/master-data/shops") return Promise.resolve({ data: [{ id: "shop-1", name: "SNMD" }] });
      if (path.startsWith("/finance/os-settlements?") || path === "/finance/os-settlements") {
        if (init) return Promise.resolve({ data: { id: "os-settlement-1" } });
        return Promise.resolve({ data: [] });
      }
      if (path.startsWith("/finance/os-settlement-drafts")) return Promise.resolve({ data: [{
        id: "batch-1", label: "June batch", pickupDate: "2026-06-01", shop: { id: "shop-1", name: "SNMD" },
        hubId: "hub-1", hub: { id: "hub-1", name: "Main Hub" }, parcelCount: 2, advancePaid: 15000,
        collectedCod: 30000, deliveryFees: 4000, returnedAdvance: 1000, unresolvedCount: 0, eligible: true, settled: false,
      }] });
      if (path === "/finance/os-settlements/preview" && init) return Promise.resolve({ data: {
        shop: { id: "shop-1", name: "SNMD" }, hubId: "hub-1",
        batches: [{ batchId: "batch-1", label: "June batch", collectedCod: 30000, deliveryFees: 4000, returnedAdvance: 1000, advanceAmount: 15000 }],
        defaults: { grossCollectedCod: 30000, advanceDeduction: 15000, returnDeduction: 1000, deliveryFeeDeduction: 4000, adjustmentAmount: 0, netAmount: 10000 },
      } });
      return Promise.resolve({ data: ledgerReport });
    });
    const user = userEvent.setup();
    renderPage("/finance?tab=settlements");
    await screen.findByRole("option", { name: "SNMD" });
    await user.selectOptions(await screen.findByRole("combobox", { name: "Online shop" }), "shop-1");
    await user.click(await screen.findByRole("checkbox", { name: "Select June batch for settlement" }));
    await user.click(screen.getByRole("button", { name: "Review settlement" }));
    expect(await screen.findByRole("form", { name: "Review settlement" })).toHaveTextContent("10,000 MMK");
    await user.click(screen.getByRole("button", { name: "Post settlement" }));
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith("/finance/os-settlements", expect.objectContaining({ method: "POST" })));
    const call = apiMock.mock.calls.find(([path, init]) => path === "/finance/os-settlements" && init)!;
    expect(JSON.parse(call[1].body)).toMatchObject({ shopId: "shop-1", hubId: "hub-1", batchIds: ["batch-1"], advanceDeduction: 15000, returnDeduction: 1000, deliveryFeeDeduction: 4000, adjustmentAmount: 0 });
  });

  it.skip("legacy: marks under-collected batches as not selectable for OS settlement", async () => {
    apiMock.mockImplementation((path: string) => {
      if (path === "/master-data/shops") return Promise.resolve({ data: [{ id: "shop-1", name: "SNMD" }] });
      if (path.startsWith("/finance/os-settlement-drafts")) return Promise.resolve({ data: [{
        id: "batch-1", label: "Over-advanced batch", pickupDate: "2026-08-11T00:00:00.000Z",
        shop: { id: "shop-1", name: "SNMD" }, hubId: "hub-1", hub: { id: "hub-1", name: "Sanchaung" },
        parcelCount: 1, advancePaid: 2000000, collectedCod: 512000, deliveryFees: 0, returnedAdvance: 0,
        unresolvedCount: 0, eligible: false, ineligibleReason: "underCollected", settled: false,
      }] });
      if (path.startsWith("/finance/os-settlements")) return Promise.resolve({ data: [] });
      if (path.startsWith("/finance/rider-outstanding")) return Promise.resolve({ data: [] });
      if (path === "/operations/batches") return Promise.resolve({ data: [] });
      if (path === "/finance/expense-categories" || path.startsWith("/finance/expenses?")) return Promise.resolve({ data: [] });
      return Promise.resolve({ data: ledgerReport });
    });
    const user = userEvent.setup();
    renderPage("/finance?tab=settlements");
    await screen.findByRole("option", { name: "SNMD" });
    await user.selectOptions(screen.getByRole("combobox", { name: "Online shop" }), "shop-1");
    expect(await screen.findByText("Under-collected")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Select Over-advanced batch for settlement" })).toBeDisabled();
  });

  it("opens the settlements tab from the os-pending-returns deep-link hash", async () => {
    apiMock.mockImplementation((path: string) => {
      if (path === "/operations/batches" || path === "/master-data/shops") return Promise.resolve({ data: [] });
      if (path === "/finance/expense-categories" || path.startsWith("/finance/expenses?")) return Promise.resolve({ data: [] });
      if (path.startsWith("/finance/rider-outstanding") || path.startsWith("/finance/os-settlement") || path.startsWith("/finance/os-pending-returns")) return Promise.resolve({ data: path.startsWith("/finance/os-pending-returns") ? emptyPendingReturns : [] });
      return Promise.resolve({ data: ledgerReport });
    });
    renderPage("/finance#os-pending-returns");
    expect(await screen.findByRole("tab", { name: "OS & riders" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: "OS pending returns" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Earlier advances needing wallet details" })).not.toBeInTheDocument();
  });

  it("opens the settlements tab from the os-settlements deep-link hash", async () => {
    apiMock.mockImplementation((path: string) => {
      if (path === "/operations/batches" || path === "/master-data/shops") return Promise.resolve({ data: [] });
      if (path === "/finance/expense-categories" || path.startsWith("/finance/expenses?")) return Promise.resolve({ data: [] });
      if (path.startsWith("/finance/rider-outstanding") || path.startsWith("/finance/os-settlement")) return Promise.resolve({ data: [] });
      return Promise.resolve({ data: ledgerReport });
    });
    renderPage("/finance#os-settlements");
    expect(await screen.findByRole("tab", { name: "OS & riders" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: "Online-shop settlements" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Earlier advances needing wallet details" })).not.toBeInTheDocument();
  });

  it("returns to Finance overview after a settlements deep-link hash", async () => {
    apiMock.mockImplementation((path: string) => {
      if (path === "/operations/batches" || path === "/master-data/shops") return Promise.resolve({ data: [] });
      if (path === "/finance/expense-categories" || path.startsWith("/finance/expenses?")) return Promise.resolve({ data: [] });
      if (path.startsWith("/finance/rider-outstanding") || path.startsWith("/finance/os-settlement")) return Promise.resolve({ data: [] });
      return Promise.resolve({ data: ledgerReport });
    });
    const user = userEvent.setup();
    renderPage("/finance#os-settlements");
    expect(await screen.findByRole("tab", { name: "OS & riders" })).toHaveAttribute("aria-selected", "true");
    await user.click(screen.getByRole("tab", { name: "Finance overview" }));
    expect(await screen.findByRole("tab", { name: "Finance overview" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: "Journal balances" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Online-shop settlements" })).not.toBeInTheDocument();
  });

  it("retries settlement history without sending a hubId", async () => {
    let historyCalls = 0;
    apiMock.mockImplementation((path: string) => {
      if (path === "/operations/batches" || path === "/master-data/shops") return Promise.resolve({ data: [] });
      if (path === "/master-data") return Promise.resolve({ data: { hubs: [] } });
      if (path === "/finance/expense-categories" || path.startsWith("/finance/expenses?")) return Promise.resolve({ data: [] });
      if (path.startsWith("/finance/os-pending-returns")) return Promise.resolve({ data: emptyPendingReturns });
      if (path.startsWith("/finance/rider-outstanding") || path.startsWith("/finance/os-settlement-drafts")) return Promise.resolve({ data: [] });
      if (path === "/finance/os-settlements" || path.startsWith("/finance/os-settlements?")) {
        historyCalls += 1;
        if (historyCalls === 1) return Promise.reject(new Error("offline"));
        return Promise.resolve({ data: [{
          id: "os-1",
          businessDate: "2026-08-12T00:00:00.000Z",
          status: "POSTED",
          netAmount: 9000,
          wallet: "CASH",
          shop: { id: "shop-1", name: "SNMD" },
          batches: [{ batchId: "batch-1" }],
        }] });
      }
      return Promise.resolve({ data: ledgerReport });
    });
    const user = userEvent.setup();
    renderPage("/finance?tab=settlements");
    expect(await screen.findByText("Settlement history could not be loaded.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("SNMD")).toBeInTheDocument();
    const historyGets = apiMock.mock.calls.filter(
      ([path, init]) => typeof path === "string" && path.startsWith("/finance/os-settlements") && !path.includes("/preview") && !init,
    );
    expect(historyGets.length).toBeGreaterThanOrEqual(2);
    expect(historyGets.every(([path]) => !String(path).includes("hubId="))).toBe(true);
  });

  it("lists OS pending returns with recoverable totals and receives a return", async () => {
    apiMock.mockImplementation((path: string, init?: RequestInit) => {
      if (path === "/operations/batches" || path === "/master-data/shops") return Promise.resolve({ data: path === "/master-data/shops" ? [{ id: "shop-1", name: "SNMD" }] : [] });
      if (path === "/master-data") return Promise.resolve({ data: { hubs: [{ id: "hub-1", name: "Main Hub" }] } });
      if (path === "/finance/expense-categories" || path.startsWith("/finance/expenses?")) return Promise.resolve({ data: [] });
      if (path.startsWith("/finance/rider-outstanding") || path.startsWith("/finance/os-settlement")) return Promise.resolve({ data: [] });
      if (path.startsWith("/finance/os-pending-returns")) return Promise.resolve({ data: {
        items: [
          {
            id: "parcel-failed",
            trackingNumber: "TRK-FAILED",
            status: "FAILED",
            advanceAmount: 8000,
            recoverableAmount: 8000,
            priorOffsetAmount: 0,
            returnDueAt: null,
            batch: { id: "batch-1", label: "August batch" },
            shop: { id: "shop-1", name: "SNMD" },
            hubId: "hub-1",
          },
          {
            id: "parcel-partial",
            trackingNumber: "TRK-PARTIAL",
            status: "PARTIAL",
            advanceAmount: 8000,
            recoverableAmount: 4000,
            priorOffsetAmount: 4000,
            returnDueAt: "2026-08-17T00:00:00.000Z",
            batch: { id: "batch-1", label: "August batch" },
            shop: { id: "shop-1", name: "SNMD" },
            hubId: "hub-1",
          },
        ],
        summary: { count: 2, totalRecoverableAmount: 12000 },
      } });
      if (path === "/finance/os-returns/receive" && init) return Promise.resolve({ data: { parcel: { status: "RETURNED" }, recoverableAmount: 8000 } });
      return Promise.resolve({ data: ledgerReport });
    });
    const user = userEvent.setup();
    renderPage("/finance?tab=settlements&businessDate=2026-08-13");
    expect(await screen.findByText("TRK-FAILED")).toBeInTheDocument();
    expect(screen.getByText("TRK-PARTIAL")).toBeInTheDocument();
    expect(screen.getByText("2 parcel(s) awaiting return")).toBeInTheDocument();
    const pendingSection = screen.getByRole("heading", { name: "OS pending returns" }).closest("div")!.parentElement!;
    expect(within(pendingSection).getByText("12,000 MMK")).toBeInTheDocument();
    expect(within(screen.getByText("TRK-FAILED").closest("tr")!).getByText("Failed")).toBeInTheDocument();
    expect(within(screen.getByText("TRK-PARTIAL").closest("tr")!).getByText("Partial")).toBeInTheDocument();
    expect(screen.getByText("TRK-PARTIAL").closest("tr")).toHaveTextContent("4,000 MMK");
    expect(screen.getByText("TRK-PARTIAL").closest("tr")).toHaveTextContent("8,000 MMK");
    await user.click(within(screen.getByText("TRK-FAILED").closest("tr")!).getByRole("button", { name: "Received" }));
    const dialog = screen.getByRole("form", { name: "Confirm return received" });
    expect(dialog).toHaveTextContent("8,000 MMK");
    await user.click(within(dialog).getByRole("button", { name: "Confirm return received" }));
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith("/finance/os-returns/receive", expect.objectContaining({ method: "POST" })));
    const receiveCall = apiMock.mock.calls.find(([path, init]) => path === "/finance/os-returns/receive" && init)!;
    expect(JSON.parse(receiveCall[1].body)).toMatchObject({
      parcelId: "parcel-failed",
      businessDate: "2026-08-13",
      idempotencyKey: expect.stringMatching(/^os-return-/),
    });
    expect(await screen.findByRole("status")).toHaveTextContent("Return received and recoverable deduction posted.");
    expect(screen.queryByRole("form", { name: "Confirm return received" })).not.toBeInTheDocument();
  });

  it("treats idempotent OS return receive replay as success", async () => {
    apiMock.mockImplementation((path: string, init?: RequestInit) => {
      if (path === "/operations/batches" || path === "/master-data/shops") return Promise.resolve({ data: path === "/master-data/shops" ? [{ id: "shop-1", name: "SNMD" }] : [] });
      if (path === "/master-data") return Promise.resolve({ data: { hubs: [{ id: "hub-1", name: "Main Hub" }] } });
      if (path === "/finance/expense-categories" || path.startsWith("/finance/expenses?")) return Promise.resolve({ data: [] });
      if (path.startsWith("/finance/rider-outstanding") || path.startsWith("/finance/os-settlement")) return Promise.resolve({ data: [] });
      if (path.startsWith("/finance/os-pending-returns")) return Promise.resolve({ data: {
        items: [{
          id: "parcel-failed",
          trackingNumber: "TRK-FAILED",
          status: "FAILED",
          advanceAmount: 8000,
          recoverableAmount: 8000,
          priorOffsetAmount: 0,
          returnDueAt: null,
          batch: { id: "batch-1", label: "August batch" },
          shop: { id: "shop-1", name: "SNMD" },
          hubId: "hub-1",
        }],
        summary: { count: 1, totalRecoverableAmount: 8000 },
      } });
      if (path === "/finance/os-returns/receive" && init) {
        return Promise.resolve({ data: { parcel: { status: "RETURNED" }, recoverableAmount: 8000, alreadyReceived: true } });
      }
      return Promise.resolve({ data: ledgerReport });
    });
    const user = userEvent.setup();
    renderPage("/finance?tab=settlements&businessDate=2026-08-13");
    await user.click(await screen.findByRole("button", { name: "Received" }));
    await user.click(within(screen.getByRole("form", { name: "Confirm return received" })).getByRole("button", { name: "Confirm return received" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Return received and recoverable deduction posted.");
    const receiveCall = apiMock.mock.calls.find(([path, init]) => path === "/finance/os-returns/receive" && init)!;
    expect(JSON.parse(receiveCall[1].body).idempotencyKey).toMatch(/^os-return-/);
  });

  it("hides Received actions for Auditor while still showing pending returns", async () => {
    authState.role = "AUDITOR";
    apiMock.mockImplementation((path: string) => {
      if (path === "/operations/batches" || path === "/master-data/shops") return Promise.resolve({ data: [] });
      if (path === "/master-data") return Promise.resolve({ data: { hubs: [] } });
      if (path === "/finance/expense-categories" || path.startsWith("/finance/expenses?")) return Promise.resolve({ data: [] });
      if (path.startsWith("/finance/rider-outstanding") || path.startsWith("/finance/os-settlement")) return Promise.resolve({ data: [] });
      if (path.startsWith("/finance/os-pending-returns")) return Promise.resolve({ data: {
        items: [{
          id: "parcel-1",
          trackingNumber: "TRK-AUD",
          status: "PENDING_RETURN",
          advanceAmount: 5000,
          recoverableAmount: 5000,
          priorOffsetAmount: 0,
          returnDueAt: "2026-08-20T00:00:00.000Z",
          batch: { id: "batch-1", label: "Batch A" },
          shop: { id: "shop-1", name: "SNMD" },
          hubId: "hub-1",
        }],
        summary: { count: 1, totalRecoverableAmount: 5000 },
      } });
      return Promise.resolve({ data: ledgerReport });
    });
    renderPage("/finance?tab=settlements");
    expect(await screen.findByText("TRK-AUD")).toBeInTheDocument();
    expect(screen.getByText("Pending return")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Received" })).not.toBeInTheDocument();
  });

  it.skip("legacy: saves a reviewed OS statement draft with an idempotency key", async () => {
    apiMock.mockImplementation((path:string,init?:RequestInit)=>{
      if(path==="/master-data/shops")return Promise.resolve({data:[{id:"shop-1",name:"SNMD"}]});
      if(path==="/master-data")return Promise.resolve({data:{hubs:[{id:"hub-1",name:"Main Hub"}]}});
      if(path.startsWith("/finance/os-settlement-drafts/saved"))return Promise.resolve({data:[]});
      if(path==="/finance/os-settlement-drafts"&&init)return Promise.resolve({data:{id:"draft-1",version:1}});
      if(path.startsWith("/finance/os-settlement-drafts"))return Promise.resolve({data:[{id:"batch-1",label:"June batch",pickupDate:"2026-06-01",shop:{id:"shop-1",name:"SNMD"},hubId:"hub-1",hub:{id:"hub-1",name:"Main Hub"},parcelCount:1,advancePaid:5000,collectedCod:10000,deliveryFees:1000,returnedAdvance:0,unresolvedCount:0,eligible:true}]});
      if(path==="/finance/os-settlements/preview"&&init)return Promise.resolve({data:{shop:{id:"shop-1",name:"SNMD"},hubId:"hub-1",batches:[{batchId:"batch-1",label:"June batch",collectedCod:1000,deliveryFees:1000,returnedAdvance:0,advanceAmount:5000}],defaults:{grossCollectedCod:1000,advanceDeduction:5000,returnDeduction:0,deliveryFeeDeduction:1000,adjustmentAmount:0,netAmount:-5000}}});
      if(path.startsWith("/finance/rider-outstanding")||path.startsWith("/finance/os-settlements")||path.startsWith("/finance/os-pending-returns"))return Promise.resolve({data:path.startsWith("/finance/os-pending-returns")?emptyPendingReturns:[]});
      if(path==="/operations/batches"||path==="/finance/expense-categories"||path.startsWith("/finance/expenses?"))return Promise.resolve({data:[]});
      return Promise.resolve({data:ledgerReport});
    });
    const user=userEvent.setup();renderPage("/finance?tab=settlements");
    const shopOption=await screen.findByRole("option",{name:"SNMD"});
    await user.selectOptions(shopOption.closest("select")!,"shop-1");
    await user.click(await screen.findByRole("checkbox",{name:"Select June batch for settlement"}));
    await user.click(screen.getByRole("button",{name:"Review settlement"}));
    await user.type(await screen.findByLabelText("Reason for saving this draft"),"Awaiting manager review");
    expect(screen.getByRole("button",{name:"Save draft"})).toBeEnabled();
    await user.click(screen.getByRole("button",{name:"Save draft"}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith("/finance/os-settlement-drafts",expect.objectContaining({method:"POST"})));
    const call=apiMock.mock.calls.find(([path,init])=>path==="/finance/os-settlement-drafts"&&init)!;
    expect(JSON.parse(call[1].body)).toEqual(expect.objectContaining({shopId:"shop-1",batchIds:["batch-1"],reason:"Awaiting manager review",advanceDeduction:5000}));
    expect(JSON.parse(call[1].body).idempotencyKey).toMatch(/^os-draft-/);
  });

  it.skip("legacy: amends a posted settlement through an explicit reversal and replacement warning", async () => {
    const posted={id:"settlement-1",businessDate:"2026-08-10",status:"POSTED",netAmount:4000,wallet:"CASH",version:2,shop:{id:"shop-1",name:"SNMD"},batches:[{batchId:"batch-1"}],advanceDeduction:5000,returnDeduction:0,deliveryFeeDeduction:1000,adjustmentAmount:0,adjustmentReason:null};
    apiMock.mockImplementation((path:string,init?:RequestInit)=>{
      if(path==="/finance/os-settlements/settlement-1"&&!init)return Promise.resolve({data:{...posted,editHistory:[{id:"audit-1",action:"REVERSED_AND_REPLACED",reason:"Correct fee",createdAt:"2026-08-10",beforeJson:"{}",afterJson:"{}"}]}});
      if(path==="/finance/os-settlements/settlement-1"&&init)return Promise.resolve({data:{id:"replacement-1"}});
      if(path==="/finance/os-settlements")return Promise.resolve({data:[posted]});
      if(path.startsWith("/finance/os-settlement-drafts")||path.startsWith("/finance/rider-outstanding"))return Promise.resolve({data:[]});
      if(path.startsWith("/finance/os-pending-returns"))return Promise.resolve({data:emptyPendingReturns});
      if(path==="/master-data")return Promise.resolve({data:{hubs:[]}});
      if(path==="/master-data/shops"||path==="/operations/batches"||path==="/finance/expense-categories"||path.startsWith("/finance/expenses?"))return Promise.resolve({data:[]});
      return Promise.resolve({data:ledgerReport});
    });
    const user=userEvent.setup();renderPage("/finance?tab=settlements");
    await user.click(await screen.findByRole("button",{name:"SNMD · version 2 details"}));
    expect(await screen.findByRole("alert")).toHaveTextContent(/reverse it and post a replacement/i);
    expect(screen.getByText("Correct fee")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Reason for amendment"),"Correct statement fee");
    await user.click(screen.getByRole("button",{name:"Reverse and post replacement"}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith("/finance/os-settlements/settlement-1",expect.objectContaining({method:"PATCH"})));
    const call=apiMock.mock.calls.find(([path,init])=>path==="/finance/os-settlements/settlement-1"&&init)!;
    expect(JSON.parse(call[1].body)).toEqual(expect.objectContaining({expectedVersion:2,reason:"Correct statement fee",advanceDeduction:5000}));
    expect(JSON.parse(call[1].body).idempotencyKey).toMatch(/^os-amend-/);
  });

  it("records OS money only through the OS account payment workflow", async () => {
    apiMock.mockImplementation((path:string,init?:RequestInit)=>{
      if(path==="/finance/os-accounts")return Promise.resolve({data:{shops:[{
        shop:{id:"shop-1",name:"SNMD"},hubId:"hub-1",originalCod:30000,advancesPaid:10000,paymentsPaid:0,returnedCod:0,paidToOsCredit:0,outstanding:20000,creditAvailable:0,accountBalance:20000,
        batches:[{batchId:"batch-1",label:"Finalized batch",pickupDate:"2026-09-10",hubId:"hub-1",originalCod:30000,advancePaid:10000,paymentPaid:0,returnedCod:0,paidToOsCredit:0,creditAvailable:0,outstanding:20000}],
      }]}});
      if(path==="/finance/os-payments"&&init)return Promise.resolve({data:{id:"payment-1"}});
      if(path.startsWith("/finance/rider-outstanding")||path.startsWith("/finance/os-settlements")||path.startsWith("/finance/os-pending-returns"))return Promise.resolve({data:path.startsWith("/finance/os-pending-returns")?emptyPendingReturns:[]});
      if(path==="/master-data/shops"||path==="/operations/batches"||path==="/finance/expense-categories"||path.startsWith("/finance/expenses?"))return Promise.resolve({data:[]});
      return Promise.resolve({data:ledgerReport});
    });
    const user=userEvent.setup();renderPage("/finance?tab=settlements");
    await user.click(await screen.findByRole("button",{name:"Settle"}));
    const form=screen.getByRole("dialog",{name:"Settle"});
    expect(within(form).getByLabelText("Cash")).toHaveValue(20000);
    await user.type(within(form).getByLabelText("note"),"Pay finalized batch");
    await user.click(within(form).getByRole("button",{name:"Save"}));
    await waitFor(()=>expect(apiMock).toHaveBeenCalledWith("/finance/os-payments",expect.objectContaining({method:"POST"})));
    expect(apiMock.mock.calls.some(([path,init])=>typeof path==="string"&&path.startsWith("/finance/os-settlement")&&Boolean(init))).toBe(false);
  });

  it("keeps legacy settlement history read-only", async () => {
    const posted={id:"settlement-1",businessDate:"2026-08-10",status:"POSTED",netAmount:4000,wallet:"CASH",version:2,shop:{id:"shop-1",name:"SNMD"},batches:[{batchId:"batch-1"}],advanceDeduction:5000,returnDeduction:0,deliveryFeeDeduction:1000,adjustmentAmount:0,adjustmentReason:null};
    apiMock.mockImplementation((path:string)=>{
      if(path==="/finance/os-settlements/settlement-1")return Promise.resolve({data:{...posted,editHistory:[{id:"audit-1",action:"REVERSED_AND_REPLACED",reason:"Historical correction",createdAt:"2026-08-10",beforeJson:"{}",afterJson:"{}"}]}});
      if(path==="/finance/os-settlements")return Promise.resolve({data:[posted]});
      if(path==="/finance/os-accounts")return Promise.resolve({data:{shops:[]}});
      if(path.startsWith("/finance/rider-outstanding")||path.startsWith("/finance/os-pending-returns"))return Promise.resolve({data:path.startsWith("/finance/os-pending-returns")?emptyPendingReturns:[]});
      if(path==="/master-data/shops"||path==="/operations/batches"||path==="/finance/expense-categories"||path.startsWith("/finance/expenses?"))return Promise.resolve({data:[]});
      return Promise.resolve({data:ledgerReport});
    });
    const user=userEvent.setup();renderPage("/finance?tab=settlements");
    expect(await screen.findByText("Historical · read only")).toBeInTheDocument();
    expect(screen.queryByRole("button",{name:"Reverse"})).not.toBeInTheDocument();
    await user.click(await screen.findByRole("button",{name:"SNMD · version 2 details"}));
    const detail=screen.getByRole("form",{name:"Amend settlement"});
    expect(within(detail).getByLabelText("Amend settlement Settlement business date")).toBeDisabled();
    expect(within(detail).getByText("Historical correction")).toBeInTheDocument();
    expect(within(detail).queryByLabelText("Reason for amendment")).not.toBeInTheDocument();
    expect(within(detail).queryByRole("button",{name:"Reverse and post replacement"})).not.toBeInTheDocument();
  });
});
