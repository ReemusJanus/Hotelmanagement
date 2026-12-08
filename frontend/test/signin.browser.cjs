// Sign-in page: hotel staff (Hotel ID + PIN) and the separate Super Admin (username + password) path.
// TEST_URL=http://127.0.0.1:5304 HOTEL=1234 PIN_ADMIN=111111 MASTER_USER=master MASTER_PASSWORD=test-master-password-1 [OUT=dir] node frontend/test/signin.browser.cjs
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'/Users/reemusjanus/Library/Caches/ms-playwright-go/1.57.0/package');
const E=process.env,U=E.TEST_URL;
(async()=>{const browser=await chromium.launch({executablePath:E.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
 try{
  for(const width of [390,1440,1024]){
   const ctx=await browser.newContext({viewport:{width,height:width<500?844:900}}),page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   const L=`signin@${width}`,shot=async n=>E.OUT&&page.screenshot({path:`${E.OUT}/${L}-${n}.png`});
   const noOverflow=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${L}: horizontal overflow`);
   await page.goto(U+'/login');await page.getByRole('heading',{name:'Welcome back'}).waitFor();
   assert.equal(await page.getByText(/NOT REQUIRED FOR SUPER ADMIN/i).count(),0,'old mixed hint removed');
   await noOverflow();await shot('hotel');
   // Hotel ID is required: a PIN alone never signs in.
   await page.getByLabel('Six-digit access PIN').fill(E.PIN_ADMIN);await page.waitForTimeout(900);assert.equal(await page.locator('.shell').count(),0);
   await page.getByLabel('Six-digit access PIN').fill('');
   // Super Admin path.
   await page.getByRole('button',{name:/Access the management portal/}).click();await page.waitForURL(/\/login\/super-admin$/);
   await page.getByRole('heading',{name:'Super Admin sign in'}).waitFor();assert.equal(await page.locator('.web-otp-grid').count(),0,'no PIN boxes for Super Admin');
   await noOverflow();await shot('master');
   await page.getByPlaceholder('your.username').fill(E.MASTER_USER);await page.getByPlaceholder('••••••••••••').fill('definitely-wrong-pass');
   await page.getByRole('button',{name:/Sign in to console/}).click();await page.getByRole('alert').filter({hasText:'Incorrect username or password'}).waitFor();
   await page.getByRole('button',{name:'Show password'}).click();assert.equal(await page.getByPlaceholder('••••••••••••').getAttribute('type'),'text');
   await page.getByPlaceholder('••••••••••••').fill(E.MASTER_PASSWORD);await page.getByRole('button',{name:/Sign in to console/}).click();
   await page.getByRole('button',{name:'Change Super Admin login'}).first().waitFor({timeout:20000});await shot('console');
   assert.equal(await page.evaluate(()=>location.pathname),'/');
   // Log out, use back link, then hotel login works as before.
   await page.evaluate(()=>{sessionStorage.clear();localStorage.removeItem('knockout-portal-role')});await page.goto(U+'/login/super-admin');
   await page.getByRole('button',{name:/Back to hotel staff sign in/}).click();await page.waitForURL(/\/login$/);
   await page.locator('.hotel-id-field input').fill(E.HOTEL);await page.keyboard.press('Tab');await page.keyboard.type(E.PIN_ADMIN);
   await page.locator('.shell').first().waitFor({timeout:20000});
   // Applicant path exists and asks only for the temporary PIN.
   await page.evaluate(()=>{sessionStorage.clear();localStorage.clear()});await page.goto(U+'/login');
   await page.getByRole('button',{name:/Continue with your temporary PIN/}).click();await page.getByRole('heading',{name:'Continue registration'}).waitFor();assert.equal(await page.locator('.hotel-id-field').count(),0);
   assert.deepEqual(errors,[]);await ctx.close();console.log('PASS',L);
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
