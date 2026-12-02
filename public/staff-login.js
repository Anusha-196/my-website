const form=document.querySelector("#staffLogin");
form.addEventListener("submit",async event=>{
  event.preventDefault();
  const button=form.querySelector("button[type=submit]"),message=document.querySelector("#loginMessage");
  button.disabled=true;message.textContent="";message.classList.remove("error");
  try{
    const response=await fetch("/api/admin/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:form.elements.email.value,password:form.elements.password.value,role:form.dataset.role})});
    const data=await response.json();if(!response.ok)throw new Error(data.message||"Sign in failed.");
    sessionStorage.setItem("markStaffToken",data.token);sessionStorage.setItem("markStaffRole",data.role);
    location.href=data.role==="hr"?"/hr-dashboard.html":"/manager-dashboard.html";
  }catch(error){message.textContent=error.message;message.classList.add("error");}
  finally{button.disabled=false;}
});
