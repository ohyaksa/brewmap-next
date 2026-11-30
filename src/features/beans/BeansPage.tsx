import { useState, type FormEvent } from "react";
import {
  getLocalDateInputValue,
  validateExistingLotSelection,
  validatePurchase
} from "./beanValidation";

type Bean = {
  id: string;
  name: string;
  country: string;
  region: string;
  farm: string;
  producer: string;
  varieties: string;
  process: string;
  altitude: string;
};

type CoffeeLot = {
  id: string;
  beanId: string;
  code: string;
  harvestYear: string;
  cropSeason: string;
  variety: string;
  process: string;
};

type Purchase = {
  id: string;
  beanId: string;
  date: string;
  quantity: number;
  unit: string;
  seller: string;
  product: string;
  amount: string;
  currency: string;
  roastDate: string;
  bestBefore: string;
  memo: string;
};

export default function BeansPage() {
  const [beans, setBeans] = useState<Bean[]>([]);
  // Existing LOT data is intentionally read-only until its storage contract is approved.
  const [lots] = useState<CoffeeLot[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [selected, setSelected] = useState("");
  const [selectedLotId, setSelectedLotId] = useState("");

  const [bean, setBean] = useState({
    name: "",
    country: "",
    region: "",
    farm: "",
    producer: "",
    varieties: "",
    process: "",
    altitude: ""
  });

  const [purchase, setPurchase] = useState({
    date: getLocalDateInputValue(),
    quantity: "200",
    unit: "g",
    seller: "",
    product: "",
    amount: "",
    currency: "KRW",
    roastDate: "",
    bestBefore: "",
    memo: ""
  });

  const [beanError, setBeanError] = useState("");
  const [purchaseError, setPurchaseError] = useState("");
  const [lotSelectionError, setLotSelectionError] = useState("");

  const active = beans.find((item) => item.id === selected);
  const records = purchases.filter((item) => item.beanId === selected);
  const beanLots = lots.filter((lot) => lot.beanId === selected);
  const selectedLot = beanLots.find((lot) => lot.id === selectedLotId);

  function addBean(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!bean.name.trim()) {
      setBeanError("원두명은 필수입니다.");
      return;
    }

    const id = crypto.randomUUID();
    setBeans((current) => [...current, { ...bean, id }]);
    setSelected(id);
    setSelectedLotId("");
    setBean({
      name: "",
      country: "",
      region: "",
      farm: "",
      producer: "",
      varieties: "",
      process: "",
      altitude: ""
    });
    setBeanError("");
    setPurchaseError("");
    setLotSelectionError("");
  }

  function selectExistingLot(lotId: string) {
    const validationError = validateExistingLotSelection(
      lotId,
      beanLots.map((lot) => lot.id)
    );

    if (validationError) {
      setLotSelectionError(validationError);
      return;
    }

    setSelectedLotId(lotId);
    setLotSelectionError("");
  }

  function addPurchase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!active) {
      setPurchaseError("먼저 원두를 선택해 주세요.");
      return;
    }

    const validationError = validatePurchase({
      date: purchase.date,
      quantity: purchase.quantity,
      amount: purchase.amount,
      currency: purchase.currency,
      roastDate: purchase.roastDate,
      bestBefore: purchase.bestBefore
    });

    if (validationError) {
      setPurchaseError(validationError);
      return;
    }

    const quantity = Number(purchase.quantity);
    setPurchases((current) => [
      ...current,
      {
        ...purchase,
        id: crypto.randomUUID(),
        beanId: selected,
        quantity
      }
    ]);

    setPurchase((current) => ({
      ...current,
      seller: "",
      product: "",
      amount: "",
      roastDate: "",
      bestBefore: "",
      memo: ""
    }));
    setPurchaseError("");
  }

  const field = (
    label: string,
    key: keyof typeof bean,
    placeholder = ""
  ) => (
    <label>
      {label}
      <input
        value={bean[key]}
        onChange={(event) =>
          setBean((current) => ({ ...current, [key]: event.target.value }))
        }
        placeholder={placeholder}
      />
    </label>
  );

  return (
    <div className="beans-workspace">
      <div className="preview-notice">
        <strong>개발 미리보기 · 임시 데이터</strong>
        <span>
          원두와 구매 기록은 현재 브라우저 메모리에만 유지됩니다. 새로고침·화면 종료 시 사라지며 Firebase에는 저장되지 않습니다.
        </span>
      </div>

      <div className="bean-layout">
        <section className="data-panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">BEAN MASTER</p>
              <h2>원두 기본 정보</h2>
            </div>
            <span className="count-pill">{beans.length}개</span>
          </div>

          <form className="entry-form" onSubmit={addBean}>
            {field("원두명 · 필수", "name", "예: 에티오피아 구지")}
            <div className="form-grid two">
              {field("국가", "country")}
              {field("지역", "region")}
            </div>
            <div className="form-grid two">
              {field("농장", "farm")}
              {field("생산자", "producer")}
            </div>
            {field("품종 · 쉼표로 구분", "varieties", "74110, 74112")}
            <div className="form-grid two">
              {field("재배 고도 (m)", "altitude", "예: 1800–2200")}
              {field("가공방식", "process", "워시드")}
            </div>
            {beanError && (
              <p className="form-error" role="alert">{beanError}</p>
            )}
            <button className="primary-action">원두 마스터 추가</button>
          </form>

          <div className="record-list">
            <div className="list-heading">
              등록한 원두 <span>{beans.length}</span>
            </div>
            {beans.length === 0 ? (
              <p className="empty-state">
                아직 원두가 없습니다. 위에서 첫 원두를 등록해 보세요.
              </p>
            ) : (
              beans.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className={"bean-row " + (selected === item.id ? "selected" : "")}
                  onClick={() => {
                    setSelected(item.id);
                    setSelectedLotId("");
                    setPurchaseError("");
                    setLotSelectionError("");
                  }}
                >
                  <span>
                    <strong>{item.name}</strong>
                    <small>
                      {[item.country, item.region, item.process]
                        .filter(Boolean)
                        .join(" · ") || "추가 정보 없음"}
                    </small>
                  </span>
                  <span className="row-chevron">›</span>
                </button>
              ))
            )}
          </div>
        </section>

        <section className="data-panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">PURCHASE RECORDS</p>
              <h2>구매 이력</h2>
            </div>
            <span className="count-pill">{records.length}건</span>
          </div>

          {!active ? (
            <p className="empty-state large">
              구매 이력을 입력하려면 먼저 원두를 등록하고 선택해 주세요.
            </p>
          ) : (
            <>
              <div className="selected-bean">
                <span>선택 원두</span>
                <strong>{active.name}</strong>
              </div>

              <div className="lot-info">
                <strong>기존 CoffeeLot 조회 · 화면상 선택</strong>
                <p>
                  현재 원두에 이미 등록된 LOT 목록만 조회하고 화면에서 하나를 선택할 수 있습니다.
                  신규 LOT 등록은 제공하지 않으며, 선택값은 PurchaseRecord에 저장하거나 영속 관계로 연결하지 않습니다.
                </p>
                <span>{beanLots.length}개 기존 LOT</span>

                {beanLots.length === 0 ? (
                  <p className="empty-state">
                    현재 미리보기에는 기존 LOT 데이터가 없습니다. LOT 미선택 상태로 구매 기록을 입력할 수 있습니다.
                  </p>
                ) : (
                  <div className="record-list">
                    {beanLots.map((lot) => (
                      <button
                        type="button"
                        key={lot.id}
                        className={
                          "bean-row " + (selectedLotId === lot.id ? "selected" : "")
                        }
                        onClick={() => selectExistingLot(lot.id)}
                      >
                        <span>
                          <strong>{lot.code || "LOT 코드 없음"}</strong>
                          <small>
                            {[lot.harvestYear, lot.cropSeason, lot.variety, lot.process]
                              .filter(Boolean)
                              .join(" · ") || "추가 정보 없음"}
                          </small>
                        </span>
                        <span className="row-chevron">
                          {selectedLotId === lot.id ? "선택됨" : "선택"}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {selectedLot && (
                  <p className="action-notice">
                    화면에서 선택한 LOT: {selectedLot.code || "LOT 코드 없음"} · 이 선택은 화면 상태일 뿐 구매 기록에 저장되지 않습니다.
                  </p>
                )}

                {selectedLotId && (
                  <button
                    type="button"
                    className="secondary-action"
                    onClick={() => selectExistingLot("")}
                  >
                    LOT 선택 해제
                  </button>
                )}

                {lotSelectionError && (
                  <p className="form-error" role="alert">{lotSelectionError}</p>
                )}
              </div>

              <form className="entry-form" onSubmit={addPurchase}>
                <div className="form-grid two">
                  <label>
                    구매일 · 필수
                    <input
                      type="date"
                      value={purchase.date}
                      onChange={(event) =>
                        setPurchase((current) => ({
                          ...current,
                          date: event.target.value
                        }))
                      }
                    />
                  </label>
                  <label>
                    구매량 · 필수
                    <div className="inline-input">
                      <input
                        inputMode="decimal"
                        value={purchase.quantity}
                        onChange={(event) =>
                          setPurchase((current) => ({
                            ...current,
                            quantity: event.target.value
                          }))
                        }
                      />
                      <select
                        value={purchase.unit}
                        onChange={(event) =>
                          setPurchase((current) => ({
                            ...current,
                            unit: event.target.value
                          }))
                        }
                      >
                        <option value="g">g</option>
                        <option value="kg">kg</option>
                      </select>
                    </div>
                  </label>
                </div>

                <div className="form-grid two">
                  <label>
                    판매처명
                    <input
                      value={purchase.seller}
                      onChange={(event) =>
                        setPurchase((current) => ({
                          ...current,
                          seller: event.target.value
                        }))
                      }
                    />
                  </label>
                  <label>
                    상품명
                    <input
                      value={purchase.product}
                      onChange={(event) =>
                        setPurchase((current) => ({
                          ...current,
                          product: event.target.value
                        }))
                      }
                    />
                  </label>
                </div>

                <div className="form-grid two">
                  <label>
                    가격
                    <input
                      inputMode="decimal"
                      value={purchase.amount}
                      onChange={(event) =>
                        setPurchase((current) => ({
                          ...current,
                          amount: event.target.value
                        }))
                      }
                      placeholder="선택 입력"
                    />
                  </label>
                  <label>
                    통화
                    <select
                      value={purchase.currency}
                      onChange={(event) =>
                        setPurchase((current) => ({
                          ...current,
                          currency: event.target.value
                        }))
                      }
                    >
                      <option value="KRW">KRW · 원</option>
                      <option value="USD">USD · 달러</option>
                      <option value="EUR">EUR · 유로</option>
                      <option value="JPY">JPY · 엔</option>
                    </select>
                  </label>
                </div>

                <div className="form-grid two">
                  <label>
                    로스팅일
                    <input
                      type="date"
                      value={purchase.roastDate}
                      onChange={(event) =>
                        setPurchase((current) => ({
                          ...current,
                          roastDate: event.target.value
                        }))
                      }
                    />
                  </label>
                  <label>
                    소비 권장기한
                    <input
                      type="date"
                      value={purchase.bestBefore}
                      onChange={(event) =>
                        setPurchase((current) => ({
                          ...current,
                          bestBefore: event.target.value
                        }))
                      }
                    />
                  </label>
                </div>

                <label>
                  구매 메모
                  <textarea
                    rows={2}
                    value={purchase.memo}
                    onChange={(event) =>
                      setPurchase((current) => ({
                        ...current,
                        memo: event.target.value
                      }))
                    }
                    placeholder="구매 당시 참고 사항"
                  />
                </label>

                {purchaseError && (
                  <p className="form-error" role="alert">{purchaseError}</p>
                )}
                <button className="primary-action">새 구매 기록 추가</button>
              </form>

              <div className="record-list">
                <div className="list-heading">
                  구매 이력 <span>{records.length}</span>
                </div>
                {records.length === 0 ? (
                  <p className="empty-state">이 원두의 구매 기록이 없습니다.</p>
                ) : (
                  records.map((record) => (
                    <div className="purchase-row" key={record.id}>
                      <div>
                        <strong>{record.date}</strong>
                        <small>
                          {record.seller || "판매처 미입력"}
                          {record.product ? " · " + record.product : ""}
                          {record.roastDate ? " · 로스팅 " + record.roastDate : ""}
                          {record.memo ? " · " + record.memo : ""}
                        </small>
                      </div>
                      <div className="purchase-value">
                        {record.quantity} {record.unit}
                        {record.amount && (
                          <small>
                            {Number(record.amount).toLocaleString()} {record.currency}
                          </small>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
