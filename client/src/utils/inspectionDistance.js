export const inspectionDistanceKm = (a, b) => {
  if (!a?.every(Number.isFinite) || !b?.every(Number.isFinite)) return null;
  const rad = Math.PI / 180;
  const latitude = Math.sin((b[0] - a[0]) * rad / 2) ** 2;
  const longitude = Math.sin((b[1] - a[1]) * rad / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, latitude + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * longitude)));
};

/** City centres, used to open the map before the customer shares an exact place. */
export const pakistanCityPoints = {
  Karachi: [24.8607, 67.0011], Lahore: [31.5204, 74.3587], Islamabad: [33.6844, 73.0479], Rawalpindi: [33.5651, 73.0169],
  Faisalabad: [31.4504, 73.135], Multan: [30.1575, 71.5249], Gujranwala: [32.1877, 74.1945], Peshawar: [34.0151, 71.5249],
  Quetta: [30.1798, 66.975], Sialkot: [32.4945, 74.5229], Hyderabad: [25.396, 68.3578], Bahawalpur: [29.3956, 71.6836],
  Sargodha: [32.0836, 72.6711], Sukkur: [27.7052, 68.8574], Larkana: [27.558, 68.2121], Okara: [30.8081, 73.4458],
  Sahiwal: [30.6682, 73.1114], Sheikhupura: [31.7131, 73.9783], Jhang: [31.2681, 72.3181], Gujrat: [32.5742, 74.0754],
  Kasur: [31.1179, 74.4408], "Rahim Yar Khan": [28.4212, 70.2989], Mardan: [34.1986, 72.0404], Abbottabad: [34.1688, 73.2215],
  Mansehra: [34.3302, 73.1968], "Dera Ghazi Khan": [30.0489, 70.6455], "Wah Cantt": [33.7715, 72.7511], Jhelum: [32.9405, 73.7276],
  Muzaffarabad: [34.37, 73.4711], Mirpur: [33.1478, 73.7517], Gilgit: [35.9208, 74.3144], Attock: [33.766, 72.3609],
};
