import {describe,expect,it} from "vitest";
import {dispatchFiltersFromSearch,dispatchFiltersToSearch,emptyDispatchFilters} from "./dispatch-filters";

describe("dispatch filters",()=>{
  it("round-trips active filters and locks focused workspace queues",()=>{
    const filters={...emptyDispatchFilters,batchId:"batch-1",status:"DELIVERED"};
    expect(dispatchFiltersToSearch(filters).toString()).toBe("batchId=batch-1&status=DELIVERED");
    expect(dispatchFiltersFromSearch(new URLSearchParams("queue=overdue&batchId=batch-1"),"return-to-os")).toMatchObject({queue:"return-to-os",batchId:"batch-1"});
  });

  it("round-trips multiple township IDs without changing legacy scalar filters or unrelated URL state",()=>{
    const params=new URLSearchParams("queue=to-assign&batchId=batch-1&township=Kamayut&sortBy=pickupDate");
    const filters={...dispatchFiltersFromSearch(params),townshipIds:"township-1,township-2"};
    const serialized=dispatchFiltersToSearch(filters);
    expect(serialized.get("townshipIds")).toBe("township-1,township-2");
    expect(serialized.get("township")).toBe("Kamayut");
    const next=new URLSearchParams(params);
    for(const [key,value] of serialized) next.set(key,value);
    expect(next.get("queue")).toBe("to-assign");
    expect(next.get("batchId")).toBe("batch-1");
    expect(next.get("sortBy")).toBe("pickupDate");
    expect(dispatchFiltersFromSearch(next).townshipIds).toBe("township-1,township-2");
  });
});
